/**
 * Crypto Risk Desk — Account Awareness Layer rule engine.
 *
 * Pure function: (positions, openOrders, fills, equity, now) → DisciplineReport.
 * No state, no memory, no side effects. Every violation is recomputed from
 * raw exchange data on every cycle. The engine audits process, never outcome.
 *
 * Spec: crd-account-awareness-phase1-spec-v1.md §5
 */

// ---------------------------------------------------------------------------
// Types — normalised shapes (raw Kraken payloads are mapped in the API route)
// ---------------------------------------------------------------------------

export type Side = "long" | "short";

export interface Position {
  symbol: string;          // e.g. "PF_SOLUSD"
  side: Side;
  size: number;            // contracts / base units (linear contracts assumed)
  entryPrice: number;
  markPrice: number | null;
  fillTime: string;        // ISO8601
}

export interface OpenOrder {
  orderId: string;
  symbol: string;
  side: "buy" | "sell";
  orderType: string;       // "lmt" | "stp" | "take_profit" | "trailing_stop" | ...
  stopPrice: number | null;
  limitPrice: number | null;
  unfilledSize: number;
  reduceOnly: boolean;
}

export interface Fill {
  fillId: string;
  symbol: string;
  side: "buy" | "sell";
  size: number;
  price: number;
  fillTime: string;        // ISO8601
}

export interface Equity {
  marginEquityUsd: number; // §11.3 open decision: margin equity is the v1 basis
}

export type Severity = "WATCH" | "VIOLATION" | "CRITICAL";
export type DisciplineStatus = "CLEAN" | "WATCH" | "VIOLATION" | "CRITICAL";

export interface Violation {
  ruleId:
    | "NAKED_POSITION"
    | "RISK_EXCEEDS_LIMIT"
    | "DAILY_TRADE_LIMIT"
    | "TRADING_AFTER_LOSS"
    | "REVENGE_SIGNATURE"
    | "ADDING_TO_LOSER";
  severity: Severity;
  headline: string;
  detail: string;
  evidence: Record<string, unknown>;
}

export interface StopCoverage {
  exists: boolean;
  triggerPrice: number | null;
  coversFullSize: boolean;
  coveredSize: number;
  riskAtStopUsd: number | null;
  riskAtStopPctEquity: number | null;
}

export interface DisciplineReport {
  tradesToday: number;
  tradesTodayLimit: number;
  realisedPnlTodayUsd: number;
  violations: Violation[];
  status: DisciplineStatus;
  stops: Record<string, StopCoverage>; // keyed by position symbol
}

// ---------------------------------------------------------------------------
// Tunable constants (the spec's open decisions live here, in one place)
// ---------------------------------------------------------------------------

export const RULES = {
  MAX_RISK_PCT: 5.0,            // §5.2
  DAILY_TRADE_LIMIT: 2,         // §5.3
  REVENGE_WINDOW_HOURS: 6,      // §5.5 / §11.2
  DAY_BOUNDARY: "UTC" as const, // §4.2 / §11.1
};

const STOP_ORDER_TYPES = new Set(["stp", "stop", "trailing_stop"]);

// ---------------------------------------------------------------------------
// Fill-stream position reconstruction
// ---------------------------------------------------------------------------
// Kraken's /fills endpoint returns executions, not intents. To distinguish
// opening from closing fills, and to compute realised PnL, we replay fills
// chronologically per symbol against a running net position (average-cost,
// linear contracts).
// ---------------------------------------------------------------------------

export interface ReplayEvent {
  fill: Fill;
  kind: "open" | "close" | "flip";
  netAfter: number;            // signed net position after this fill (+long/−short)
  realisedPnl: number;         // realised on the closing portion (0 for opens)
  entryDirection: Side | null; // direction of exposure this fill ADDED, if any
}

export interface ClosedEpisode {
  symbol: string;
  direction: Side;
  closedAt: string;            // time net position reached zero (or flipped)
  realisedPnl: number;         // cumulative PnL of the episode
}

export interface ReplayResult {
  events: ReplayEvent[];
  closedEpisodes: ClosedEpisode[];
}

export function replayFills(fills: Fill[]): ReplayResult {
  const sorted = [...fills].sort(
    (a, b) => Date.parse(a.fillTime) - Date.parse(b.fillTime)
  );

  const events: ReplayEvent[] = [];
  const closedEpisodes: ClosedEpisode[] = [];

  const book = new Map<
    string,
    { net: number; avgEntry: number; episodePnl: number }
  >();

  for (const fill of sorted) {
    const state = book.get(fill.symbol) ?? { net: 0, avgEntry: 0, episodePnl: 0 };
    const signed = fill.side === "buy" ? fill.size : -fill.size;
    const prevNet = state.net;
    const newNet = prevNet + signed;

    let kind: ReplayEvent["kind"];
    let realisedPnl = 0;
    let entryDirection: Side | null = null;

    const sameDirection = prevNet === 0 || Math.sign(signed) === Math.sign(prevNet);

    if (sameDirection) {
      // Pure open / scale-in: new average entry.
      kind = "open";
      entryDirection = signed > 0 ? "long" : "short";
      const totalAbs = Math.abs(prevNet) + Math.abs(signed);
      state.avgEntry =
        totalAbs === 0
          ? 0
          : (state.avgEntry * Math.abs(prevNet) + fill.price * Math.abs(signed)) /
            totalAbs;
      state.net = newNet;
    } else {
      // Closing some, all, or flipping through zero.
      const closedSize = Math.min(Math.abs(signed), Math.abs(prevNet));
      const direction: Side = prevNet > 0 ? "long" : "short";
      realisedPnl =
        direction === "long"
          ? (fill.price - state.avgEntry) * closedSize
          : (state.avgEntry - fill.price) * closedSize;
      state.episodePnl += realisedPnl;

      if (Math.abs(signed) < Math.abs(prevNet)) {
        kind = "close"; // partial close, position survives, avg entry unchanged
        state.net = newNet;
      } else {
        // Episode ends (flat or flip).
        closedEpisodes.push({
          symbol: fill.symbol,
          direction,
          closedAt: fill.fillTime,
          realisedPnl: state.episodePnl,
        });
        state.episodePnl = 0;
        if (Math.abs(signed) === Math.abs(prevNet)) {
          kind = "close";
          state.net = 0;
          state.avgEntry = 0;
        } else {
          kind = "flip"; // remainder opens a new episode in the other direction
          entryDirection = signed > 0 ? "long" : "short";
          state.net = newNet;
          state.avgEntry = fill.price;
        }
      }
    }

    book.set(fill.symbol, state);
    events.push({ fill, kind, netAfter: state.net, realisedPnl, entryDirection });
  }

  return { events, closedEpisodes };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function startOfDayUtc(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

function isToday(iso: string, now: Date): boolean {
  return Date.parse(iso) >= startOfDayUtc(now);
}

/**
 * Count discrete entries today. Opening fills on the same symbol+direction
 * within the same 60-second window collapse into one entry (a single order
 * filling in parts is one trade); scale-ins later count separately (§5.3).
 */
export function countEntriesToday(events: ReplayEvent[], now: Date): number {
  const opens = events.filter(
    (e) =>
      (e.kind === "open" || e.kind === "flip") &&
      e.entryDirection !== null &&
      isToday(e.fill.fillTime, now)
  );

  let count = 0;
  let lastKey = "";
  let lastTime = -Infinity;
  for (const e of opens) {
    const key = `${e.fill.symbol}:${e.entryDirection}`;
    const t = Date.parse(e.fill.fillTime);
    if (key !== lastKey || t - lastTime > 60_000) count++;
    lastKey = key;
    lastTime = t;
  }
  return count;
}

function stopCoverageFor(
  position: Position,
  orders: OpenOrder[],
  equity: Equity
): StopCoverage {
  const reduceSide = position.side === "long" ? "sell" : "buy";
  const stops = orders.filter(
    (o) =>
      o.symbol === position.symbol &&
      o.side === reduceSide &&
      STOP_ORDER_TYPES.has(o.orderType.toLowerCase())
  );

  const coveredSize = stops.reduce((s, o) => s + o.unfilledSize, 0);
  const exists = stops.length > 0;
  // Nearest stop to current price is the operative one for risk maths.
  const trigger = exists
    ? stops.reduce((best, o) => {
        if (o.stopPrice === null) return best;
        if (best === null) return o.stopPrice;
        return position.side === "long"
          ? Math.max(best, o.stopPrice)
          : Math.min(best, o.stopPrice);
      }, null as number | null)
    : null;

  let riskAtStopUsd: number | null = null;
  let riskAtStopPctEquity: number | null = null;
  if (trigger !== null) {
    riskAtStopUsd =
      Math.abs(position.entryPrice - trigger) *
      Math.min(coveredSize, position.size);
    riskAtStopPctEquity =
      equity.marginEquityUsd > 0
        ? (riskAtStopUsd / equity.marginEquityUsd) * 100
        : null;
  }

  return {
    exists,
    triggerPrice: trigger,
    coversFullSize: coveredSize >= position.size - 1e-9,
    coveredSize,
    riskAtStopUsd,
    riskAtStopPctEquity,
  };
}

const fmtUsd = (n: number) =>
  `$${Math.abs(n).toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;
const fmtTime = (iso: string) => iso.slice(11, 16) + " UTC";

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

export function runRuleEngine(
  positions: Position[],
  openOrders: OpenOrder[],
  fills: Fill[],
  equity: Equity,
  now: Date = new Date()
): DisciplineReport {
  const violations: Violation[] = [];
  const stops: Record<string, StopCoverage> = {};

  const { events, closedEpisodes } = replayFills(fills);
  const todaysEvents = events.filter((e) => isToday(e.fill.fillTime, now));
  const realisedPnlTodayUsd = todaysEvents.reduce(
    (s, e) => s + e.realisedPnl,
    0
  );

  // --- 5.1 NAKED_POSITION + 5.2 RISK_EXCEEDS_LIMIT ------------------------
  for (const pos of positions) {
    const cover = stopCoverageFor(pos, openOrders, equity);
    stops[pos.symbol] = cover;

    if (!cover.exists) {
      violations.push({
        ruleId: "NAKED_POSITION",
        severity: "CRITICAL",
        headline: `${pos.symbol} ${pos.side} has no stop. Mental stops are not stops.`,
        detail: `Open ${pos.side} of ${pos.size} at ${pos.entryPrice} with no live stop order on the book. Risk at stop: incalculable. There is no stop.`,
        evidence: { position: pos, openOrdersForSymbol: openOrders.filter(o => o.symbol === pos.symbol) },
      });
      continue; // risk check is meaningless without a stop
    }

    if (!cover.coversFullSize) {
      violations.push({
        ruleId: "NAKED_POSITION",
        severity: "VIOLATION",
        headline: `${pos.symbol} stop covers ${cover.coveredSize} of ${pos.size}. The remainder is naked.`,
        detail: `Stop order(s) cover ${cover.coveredSize}; position size is ${pos.size}. ${(pos.size - cover.coveredSize).toFixed(4)} units have no exit.`,
        evidence: { position: pos, coverage: cover },
      });
    }

    if (
      cover.riskAtStopPctEquity !== null &&
      cover.riskAtStopPctEquity > RULES.MAX_RISK_PCT
    ) {
      violations.push({
        ruleId: "RISK_EXCEEDS_LIMIT",
        severity: "VIOLATION",
        headline: `${pos.symbol} risks ${cover.riskAtStopPctEquity.toFixed(1)}% of equity at the stop. The limit is ${RULES.MAX_RISK_PCT}%.`,
        detail: `Risk at stop ${fmtUsd(cover.riskAtStopUsd!)} against margin equity ${fmtUsd(equity.marginEquityUsd)}.`,
        evidence: { position: pos, coverage: cover, equity },
      });
    }
  }

  // --- 5.3 DAILY_TRADE_LIMIT ----------------------------------------------
  const tradesToday = countEntriesToday(events, now);
  if (tradesToday >= RULES.DAILY_TRADE_LIMIT + 1) {
    violations.push({
      ruleId: "DAILY_TRADE_LIMIT",
      severity: "VIOLATION",
      headline: `${tradesToday} entries today. The limit is ${RULES.DAILY_TRADE_LIMIT}.`,
      detail: `Entry count derived from today's fills (00:00 UTC boundary).`,
      evidence: { tradesToday, limit: RULES.DAILY_TRADE_LIMIT },
    });
  } else if (tradesToday === RULES.DAILY_TRADE_LIMIT) {
    violations.push({
      ruleId: "DAILY_TRADE_LIMIT",
      severity: "WATCH",
      headline: `Trade limit reached (${tradesToday}/${RULES.DAILY_TRADE_LIMIT}). The next entry breaks the rule.`,
      detail: `This is a warning state, not a violation. It exists to make the approach to the line visible before the fill.`,
      evidence: { tradesToday, limit: RULES.DAILY_TRADE_LIMIT },
    });
  }

  // --- 5.4 TRADING_AFTER_LOSS ----------------------------------------------
  const lossesToday = closedEpisodes.filter(
    (ep) => ep.realisedPnl < 0 && isToday(ep.closedAt, now)
  );
  if (lossesToday.length > 0) {
    const firstLoss = lossesToday.reduce((a, b) =>
      Date.parse(a.closedAt) <= Date.parse(b.closedAt) ? a : b
    );
    const entriesAfterLoss = todaysEvents.filter(
      (e) =>
        (e.kind === "open" || e.kind === "flip") &&
        Date.parse(e.fill.fillTime) > Date.parse(firstLoss.closedAt)
    );
    for (const e of entriesAfterLoss) {
      violations.push({
        ruleId: "TRADING_AFTER_LOSS",
        severity: "VIOLATION",
        headline: `No trading after realised losses. You realised −${fmtUsd(firstLoss.realisedPnl)} at ${fmtTime(firstLoss.closedAt)} and entered ${e.fill.symbol} at ${fmtTime(e.fill.fillTime)}.`,
        detail: `Realised PnL today is ${fmtUsd(realisedPnlTodayUsd)} ${realisedPnlTodayUsd < 0 ? "down" : "up"}. The rule is unconditional: a realised loss ends the trading day.`,
        evidence: { loss: firstLoss, entry: e.fill },
      });
    }
  }

  // --- 5.5 REVENGE_SIGNATURE ------------------------------------------------
  const windowMs = RULES.REVENGE_WINDOW_HOURS * 3600_000;
  for (const e of events) {
    if (e.kind !== "open" && e.kind !== "flip") continue;
    if (!e.entryDirection) continue;
    const t = Date.parse(e.fill.fillTime);
    const match = closedEpisodes.find(
      (ep) =>
        ep.symbol === e.fill.symbol &&
        ep.direction === e.entryDirection &&
        ep.realisedPnl < 0 &&
        t > Date.parse(ep.closedAt) &&
        t - Date.parse(ep.closedAt) <= windowMs
    );
    if (match) {
      const hours = ((t - Date.parse(match.closedAt)) / 3600_000).toFixed(1);
      violations.push({
        ruleId: "REVENGE_SIGNATURE",
        severity: "CRITICAL",
        headline: `Revenge signature: ${e.fill.symbol} ${e.entryDirection}, ${hours}h after a realised loss in the same direction. This is the pattern.`,
        detail: `Closed ${match.direction} at a loss of ${fmtUsd(match.realisedPnl)} at ${fmtTime(match.closedAt)}; re-entered ${e.entryDirection} at ${fmtTime(e.fill.fillTime)}. Same asset, same direction, inside the ${RULES.REVENGE_WINDOW_HOURS}-hour window.`,
        evidence: { losingEpisode: match, reentry: e.fill },
      });
    }
  }

  // --- 5.6 ADDING_TO_LOSER ---------------------------------------------------
  for (const pos of positions) {
    if (pos.markPrice === null) continue;
    const underwater =
      pos.side === "long"
        ? pos.markPrice < pos.entryPrice
        : pos.markPrice > pos.entryPrice;
    if (!underwater) continue;

    // Scale-in detected: an "open" event today on this symbol+direction whose
    // prior net was non-zero (i.e. it increased an existing position).
    const scaleIns = todaysEvents.filter(
      (e) =>
        e.kind === "open" &&
        e.fill.symbol === pos.symbol &&
        e.entryDirection === pos.side &&
        Math.abs(e.netAfter) > e.fill.size + 1e-9
    );
    for (const s of scaleIns) {
      violations.push({
        ruleId: "ADDING_TO_LOSER",
        severity: "VIOLATION",
        headline: `${pos.symbol} position size increased while underwater. No adding to losing positions.`,
        detail: `Scale-in of ${s.fill.size} at ${s.fill.price} (${fmtTime(s.fill.fillTime)}); position is currently ${pos.side} with mark ${pos.markPrice} against entry ${pos.entryPrice}.`,
        evidence: { scaleIn: s.fill, position: pos },
      });
    }
  }

  // --- Status: worst severity present ----------------------------------------
  const status: DisciplineStatus = violations.some((v) => v.severity === "CRITICAL")
    ? "CRITICAL"
    : violations.some((v) => v.severity === "VIOLATION")
    ? "VIOLATION"
    : violations.some((v) => v.severity === "WATCH")
    ? "WATCH"
    : "CLEAN";

  return {
    tradesToday,
    tradesTodayLimit: RULES.DAILY_TRADE_LIMIT,
    realisedPnlTodayUsd,
    violations,
    status,
    stops,
  };
}
