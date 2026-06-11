"use client";

/**
 * PositionsPanel — live positions with stop coverage and risk-at-stop.
 * Spec §6.1. Polls /api/account every 30s while mounted.
 *
 * Visual language matches CRD: dark surface, quiet when clean, loud only
 * when the rules demand it. Flat is rendered as a calm single line, not
 * an empty state — flat is a position too.
 */

import { useEffect, useState, useCallback } from "react";

export interface AccountSnapshot {
  success: boolean;
  error_code?: "KEY_MISSING" | "KEY_INVALID" | "UPSTREAM";
  as_of?: string;
  equity?: {
    margin_equity_usd: number;
    available_margin_usd: number;
    unrealised_pnl_usd: number;
  };
  positions?: PositionRow[];
  discipline?: DisciplineBlock;
}

export interface PositionRow {
  symbol: string;
  side: "long" | "short";
  size: number;
  entry_price: number;
  mark_price: number | null;
  unrealised_pnl_usd: number | null;
  unrealised_pnl_pct_equity: number | null;
  fill_time: string;
  stop: {
    exists: boolean;
    trigger_price: number | null;
    covers_full_size: boolean;
    risk_at_stop_usd: number | null;
    risk_at_stop_pct_equity: number | null;
  } | null;
}

export interface DisciplineBlock {
  trades_today: number;
  trades_today_limit: number;
  realised_pnl_today_usd: number;
  status: "CLEAN" | "WATCH" | "VIOLATION" | "CRITICAL";
  violations: {
    ruleId: string;
    severity: "WATCH" | "VIOLATION" | "CRITICAL";
    headline: string;
    detail: string;
    evidence: Record<string, unknown>;
  }[];
}

const POLL_MS = 30_000;

export function useAccountSnapshot() {
  const [snapshot, setSnapshot] = useState<AccountSnapshot | null>(null);
  const [lastGood, setLastGood] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const poll = useCallback(async () => {
    try {
      const res = await fetch("/api/account", { cache: "no-store" });
      const json: AccountSnapshot = await res.json();
      if (json.success) {
        setSnapshot(json);
        setLastGood(json.as_of ?? null);
        setOffline(false);
      } else {
        setSnapshot((prev) => prev ?? json);
        setOffline(true);
        if (json.error_code) setSnapshot((prev) => ({ ...(prev ?? json), error_code: json.error_code }));
      }
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => clearInterval(id);
  }, [poll]);

  return { snapshot, lastGood, offline };
}

const usd = (n: number | null) =>
  n === null
    ? "—"
    : `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-GB", {
        maximumFractionDigits: 2,
      })}`;

function StopBadge({ stop }: { stop: PositionRow["stop"] }) {
  if (!stop || !stop.exists) {
    return (
      <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-wide bg-red-950 text-red-400 border border-red-800">
        NO STOP
      </span>
    );
  }
  if (!stop.covers_full_size) {
    return (
      <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-wide bg-amber-950 text-amber-400 border border-amber-800">
        PARTIAL @ {stop.trigger_price}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium tracking-wide bg-emerald-950/60 text-emerald-500 border border-emerald-900">
      STOP @ {stop.trigger_price}
      {stop.risk_at_stop_pct_equity !== null && (
        <span className="text-emerald-600">
          · {stop.risk_at_stop_pct_equity.toFixed(1)}%
        </span>
      )}
    </span>
  );
}

export default function PositionsPanel() {
  const { snapshot, lastGood, offline } = useAccountSnapshot();

  if (snapshot?.error_code === "KEY_MISSING") {
    return (
      <Frame title="POSITIONS" stale>
        <p className="text-sm text-zinc-500">
          Account layer not configured. Set KRAKEN_FUTURES_API_KEY and
          KRAKEN_FUTURES_API_SECRET (read-only key) in the environment.
        </p>
      </Frame>
    );
  }
  if (snapshot?.error_code === "KEY_INVALID") {
    return (
      <Frame title="POSITIONS" stale>
        <p className="text-sm text-red-400">
          Key invalid. Kraken rejected authentication — the key may be revoked
          or the secret mistyped.
        </p>
      </Frame>
    );
  }

  const positions = snapshot?.positions ?? [];
  const eq = snapshot?.equity;

  return (
    <Frame
      title="POSITIONS"
      stale={offline}
      meta={
        lastGood
          ? `${offline ? "offline · last good " : "as of "}${lastGood.slice(11, 19)} UTC`
          : "connecting…"
      }
    >
      {positions.length === 0 ? (
        <p className="text-sm text-zinc-400">
          Flat.{" "}
          {eq && (
            <span className="text-zinc-500">
              Margin equity {usd(eq.margin_equity_usd)}.
            </span>
          )}
        </p>
      ) : (
        <div className={offline ? "opacity-50" : ""}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-zinc-600">
                <th className="pb-2 font-medium">Symbol</th>
                <th className="pb-2 font-medium">Side</th>
                <th className="pb-2 font-medium text-right">Size</th>
                <th className="pb-2 font-medium text-right">Entry</th>
                <th className="pb-2 font-medium text-right">Mark</th>
                <th className="pb-2 font-medium text-right">uPnL</th>
                <th className="pb-2 font-medium text-right">Stop</th>
              </tr>
            </thead>
            <tbody className="text-zinc-300">
              {positions.map((p) => (
                <tr key={p.symbol} className="border-t border-zinc-800/60">
                  <td className="py-2 font-mono text-xs">{p.symbol}</td>
                  <td
                    className={`py-2 text-xs font-semibold ${
                      p.side === "long" ? "text-emerald-500" : "text-red-400"
                    }`}
                  >
                    {p.side.toUpperCase()}
                  </td>
                  <td className="py-2 text-right font-mono text-xs">{p.size}</td>
                  <td className="py-2 text-right font-mono text-xs">
                    {p.entry_price}
                  </td>
                  <td className="py-2 text-right font-mono text-xs">
                    {p.mark_price ?? "—"}
                  </td>
                  <td
                    className={`py-2 text-right font-mono text-xs ${
                      (p.unrealised_pnl_usd ?? 0) < 0
                        ? "text-red-400"
                        : "text-emerald-500"
                    }`}
                  >
                    {usd(p.unrealised_pnl_usd)}
                    {p.unrealised_pnl_pct_equity !== null && (
                      <span className="text-zinc-600">
                        {" "}
                        ({p.unrealised_pnl_pct_equity.toFixed(2)}%)
                      </span>
                    )}
                  </td>
                  <td className="py-2 text-right">
                    <StopBadge stop={p.stop} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {eq && (
            <p className="mt-3 text-[11px] text-zinc-600">
              Margin equity {usd(eq.margin_equity_usd)} · available{" "}
              {usd(eq.available_margin_usd)} · unrealised{" "}
              {usd(eq.unrealised_pnl_usd)}
            </p>
          )}
        </div>
      )}
    </Frame>
  );
}

function Frame({
  title,
  meta,
  stale,
  children,
}: {
  title: string;
  meta?: string;
  stale?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={`rounded-lg border bg-zinc-950 p-4 ${
        stale ? "border-zinc-800 opacity-90" : "border-zinc-800"
      }`}
    >
      <header className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
          {title}
        </h2>
        {meta && <span className="text-[11px] text-zinc-600">{meta}</span>}
      </header>
      {children}
    </section>
  );
}
