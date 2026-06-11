/**
 * /api/account — Account Awareness Layer (Phase 1).
 *
 * Server-side only. Polls Kraken Futures with a READ-ONLY key, normalises
 * the payloads, runs the rule engine, returns one consolidated snapshot.
 * The key never reaches the client. The secret never appears in any log,
 * error message, or response.
 *
 * Spec: crd-account-awareness-phase1-spec-v1.md §3–§4
 */

import { NextResponse } from "next/server";
import { buildAuthHeaders } from "@/app/lib/krakenFuturesAuth";
import {
  runRuleEngine,
  type Position,
  type OpenOrder,
  type Fill,
} from "@/app/lib/ruleEngine";

export const dynamic = "force-dynamic";

const BASE = "https://futures.kraken.com";
const FILLS_TTL_MS = 120_000; // §3.3: fills polled on a slower cadence

// Module-level cache. On serverless this survives only per warm instance —
// that's fine; it's an optimisation, not a correctness requirement.
let fillsCache: { at: number; fills: Fill[] } | null = null;

// ---------------------------------------------------------------------------

async function krakenGet(path: string): Promise<any> {
  const apiKey = process.env.KRAKEN_FUTURES_API_KEY;
  const apiSecret = process.env.KRAKEN_FUTURES_API_SECRET;
  if (!apiKey || !apiSecret) {
    throw new KrakenError("KEY_MISSING", "API credentials not configured");
  }

  const headers = buildAuthHeaders(apiKey, apiSecret, path, "");
  const res = await fetch(`${BASE}${path}`, {
    headers: { ...headers, Accept: "application/json" },
    cache: "no-store",
  });

  if (res.status === 401 || res.status === 403) {
    throw new KrakenError("KEY_INVALID", `Authentication failed (${res.status})`);
  }
  if (!res.ok) {
    throw new KrakenError("UPSTREAM", `Kraken returned ${res.status}`);
  }
  const json = await res.json();
  if (json.result && json.result !== "success") {
    throw new KrakenError("UPSTREAM", `Kraken error: ${json.error ?? "unknown"}`);
  }
  return json;
}

async function krakenPublic(path: string): Promise<any> {
  const res = await fetch(`${BASE}${path}`, { cache: "no-store" });
  if (!res.ok) throw new KrakenError("UPSTREAM", `Kraken returned ${res.status}`);
  return res.json();
}

class KrakenError extends Error {
  constructor(public code: "KEY_MISSING" | "KEY_INVALID" | "UPSTREAM", msg: string) {
    super(msg);
  }
}

// ---------------------------------------------------------------------------
// Normalisers — raw Kraken shapes → engine shapes. Defensive throughout:
// field names verified against docs, but every access has a fallback.
// ---------------------------------------------------------------------------

function normalisePositions(raw: any, marks: Map<string, number>): Position[] {
  const arr = raw?.openPositions ?? [];
  return arr.map((p: any): Position => ({
    symbol: String(p.symbol ?? "").toUpperCase(),
    side: p.side === "short" ? "short" : "long",
    size: Number(p.size ?? 0),
    entryPrice: Number(p.price ?? 0),
    markPrice: marks.get(String(p.symbol ?? "").toUpperCase()) ?? null,
    fillTime: String(p.fillTime ?? ""),
  }));
}

function normaliseOrders(raw: any): OpenOrder[] {
  const arr = raw?.openOrders ?? [];
  return arr.map((o: any): OpenOrder => ({
    orderId: String(o.order_id ?? o.orderId ?? ""),
    symbol: String(o.symbol ?? "").toUpperCase(),
    side: o.side === "sell" ? "sell" : "buy",
    orderType: String(o.orderType ?? o.type ?? ""),
    stopPrice: o.stopPrice != null ? Number(o.stopPrice) : null,
    limitPrice: o.limitPrice != null ? Number(o.limitPrice) : null,
    unfilledSize: Number(o.unfilledSize ?? o.qty ?? 0),
    reduceOnly: Boolean(o.reduceOnly),
  }));
}

function normaliseFills(raw: any): Fill[] {
  const arr = raw?.fills ?? [];
  return arr.map((f: any): Fill => ({
    fillId: String(f.fill_id ?? f.fillId ?? ""),
    symbol: String(f.symbol ?? "").toUpperCase(),
    side: f.side === "sell" ? "sell" : "buy",
    size: Number(f.size ?? 0),
    price: Number(f.price ?? 0),
    fillTime: String(f.fillTime ?? ""),
  }));
}

function extractMarks(raw: any): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of raw?.tickers ?? []) {
    const mark = Number(t.markPrice ?? t.last ?? NaN);
    if (!Number.isNaN(mark)) m.set(String(t.symbol ?? "").toUpperCase(), mark);
  }
  return m;
}

/**
 * Margin equity from /accounts. Multi-collateral wallet ("flex") exposes
 * portfolioValue; single-collateral wallets expose per-account marginValues.
 * We take flex.portfolioValue when present, else sum account portfolio values.
 * §11.3: margin equity (incl. unrealised) is the v1 risk basis.
 */
function extractEquity(raw: any): { marginEquityUsd: number; availableMarginUsd: number; unrealisedPnlUsd: number } {
  const flex = raw?.accounts?.flex;
  if (flex) {
    return {
      marginEquityUsd: Number(flex.portfolioValue ?? flex.balanceValue ?? 0),
      availableMarginUsd: Number(flex.availableMargin ?? 0),
      unrealisedPnlUsd: Number(flex.totalUnrealized ?? flex.pnl ?? 0),
    };
  }
  let equity = 0, available = 0, upnl = 0;
  for (const acc of Object.values<any>(raw?.accounts ?? {})) {
    equity += Number(acc?.auxiliary?.pv ?? acc?.marginValues?.pv ?? 0);
    available += Number(acc?.auxiliary?.af ?? acc?.marginValues?.af ?? 0);
    upnl += Number(acc?.auxiliary?.pnl ?? 0);
  }
  return { marginEquityUsd: equity, availableMarginUsd: available, unrealisedPnlUsd: upnl };
}

// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const now = Date.now();

    const [positionsRaw, ordersRaw, accountsRaw, tickersRaw] = await Promise.all([
      krakenGet("/derivatives/api/v3/openpositions"),
      krakenGet("/derivatives/api/v3/openorders"),
      krakenGet("/derivatives/api/v3/accounts"),
      krakenPublic("/derivatives/api/v3/tickers"),
    ]);

    if (!fillsCache || now - fillsCache.at > FILLS_TTL_MS) {
      const fillsRaw = await krakenGet("/derivatives/api/v3/fills");
      fillsCache = { at: now, fills: normaliseFills(fillsRaw) };
    }

    const marks = extractMarks(tickersRaw);
    const positions = normalisePositions(positionsRaw, marks);
    const openOrders = normaliseOrders(ordersRaw);
    const equity = extractEquity(accountsRaw);

    const discipline = runRuleEngine(
      positions,
      openOrders,
      fillsCache.fills,
      { marginEquityUsd: equity.marginEquityUsd },
      new Date(now)
    );

    return NextResponse.json({
      success: true,
      as_of: new Date(now).toISOString(),
      fills_as_of: new Date(fillsCache.at).toISOString(),
      equity: {
        margin_equity_usd: equity.marginEquityUsd,
        available_margin_usd: equity.availableMarginUsd,
        unrealised_pnl_usd: equity.unrealisedPnlUsd,
      },
      positions: positions.map((p) => {
        const stop = discipline.stops[p.symbol];
        const upnl =
          p.markPrice === null
            ? null
            : (p.side === "long"
                ? p.markPrice - p.entryPrice
                : p.entryPrice - p.markPrice) * p.size;
        return {
          symbol: p.symbol,
          side: p.side,
          size: p.size,
          entry_price: p.entryPrice,
          mark_price: p.markPrice,
          unrealised_pnl_usd: upnl,
          unrealised_pnl_pct_equity:
            upnl !== null && equity.marginEquityUsd > 0
              ? (upnl / equity.marginEquityUsd) * 100
              : null,
          fill_time: p.fillTime,
          stop: stop
            ? {
                exists: stop.exists,
                trigger_price: stop.triggerPrice,
                covers_full_size: stop.coversFullSize,
                risk_at_stop_usd: stop.riskAtStopUsd,
                risk_at_stop_pct_equity: stop.riskAtStopPctEquity,
              }
            : null,
        };
      }),
      discipline: {
        trades_today: discipline.tradesToday,
        trades_today_limit: discipline.tradesTodayLimit,
        realised_pnl_today_usd: discipline.realisedPnlTodayUsd,
        status: discipline.status,
        violations: discipline.violations,
      },
    });
  } catch (err) {
    const e = err instanceof KrakenError ? err : new KrakenError("UPSTREAM", "Unexpected failure");
    const status = e.code === "KEY_INVALID" ? 401 : e.code === "KEY_MISSING" ? 503 : 502;
    // Never echo internals; codes only. The frontend maps these to honest states.
    return NextResponse.json(
      { success: false, error_code: e.code },
      { status }
    );
  }
}
