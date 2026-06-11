"use client";

/**
 * DisciplineStrip — the thin strip below the risk banner, plus violation
 * cards. Spec §6.2–6.3.
 *
 * CLEAN recedes. WATCH persists in amber. VIOLATION is red with the headline
 * inline. CRITICAL is full-width, does not collapse, does not dismiss, and
 * does not expire while the condition persists on-exchange. The evidence
 * makes the argument; the copy never editorialises beyond the headline.
 */

import { useState } from "react";
import { useAccountSnapshot, type DisciplineBlock } from "./PositionsPanel";

const usd = (n: number) =>
  `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-GB", {
    maximumFractionDigits: 2,
  })}`;

const STATUS_STYLES: Record<
  DisciplineBlock["status"],
  { strip: string; label: string }
> = {
  CLEAN: {
    strip: "border-zinc-800 bg-zinc-950 text-zinc-500",
    label: "text-emerald-600",
  },
  WATCH: {
    strip: "border-amber-800 bg-amber-950/40 text-amber-300",
    label: "text-amber-400",
  },
  VIOLATION: {
    strip: "border-red-800 bg-red-950/40 text-red-300",
    label: "text-red-400",
  },
  CRITICAL: {
    strip: "border-red-700 bg-red-950/70 text-red-200",
    label: "text-red-300",
  },
};

export default function DisciplineStrip() {
  const { snapshot, lastGood, offline } = useAccountSnapshot();
  const d = snapshot?.discipline;

  if (!d) {
    return (
      <div className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-[12px] text-zinc-600">
        DISCIPLINE: {offline ? "offline" : "connecting…"}
        {offline && lastGood && (
          <span> (last good {lastGood.slice(11, 19)} UTC)</span>
        )}
      </div>
    );
  }

  const s = STATUS_STYLES[d.status];
  const critical = d.violations.filter((v) => v.severity === "CRITICAL");
  const rest = d.violations.filter((v) => v.severity !== "CRITICAL");

  return (
    <div className="space-y-2">
      {/* The strip */}
      <div
        className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border px-3 py-2 text-[12px] tracking-wide ${s.strip} ${
          offline ? "opacity-60" : ""
        }`}
      >
        <span>
          TRADES TODAY{" "}
          <strong className="font-semibold">
            {d.trades_today}/{d.trades_today_limit}
          </strong>
        </span>
        <span>
          REALISED P&L{" "}
          <strong
            className={`font-semibold ${
              d.realised_pnl_today_usd < 0 ? "text-red-400" : ""
            }`}
          >
            {usd(d.realised_pnl_today_usd)}
          </strong>
        </span>
        <span>
          DISCIPLINE: <strong className={`font-semibold ${s.label}`}>{d.status}</strong>
        </span>
        {offline && lastGood && (
          <span className="text-zinc-500">
            offline · last good {lastGood.slice(11, 19)} UTC
          </span>
        )}
      </div>

      {/* CRITICAL: full-width, persistent, no dismiss */}
      {critical.map((v, i) => (
        <ViolationCard key={`c-${i}`} v={v} critical />
      ))}
      {rest.map((v, i) => (
        <ViolationCard key={`r-${i}`} v={v} />
      ))}
    </div>
  );
}

function ViolationCard({
  v,
  critical = false,
}: {
  v: DisciplineBlock["violations"][number];
  critical?: boolean;
}) {
  const [open, setOpen] = useState(critical); // CRITICAL arrives expanded

  const palette = critical
    ? "border-red-700 bg-red-950/60"
    : v.severity === "VIOLATION"
    ? "border-red-900 bg-red-950/30"
    : "border-amber-900 bg-amber-950/30";

  return (
    <div className={`rounded-md border px-3 py-2 ${palette}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-start justify-between gap-3 text-left"
        aria-expanded={open}
      >
        <span
          className={`text-[13px] font-medium leading-snug ${
            critical
              ? "text-red-200"
              : v.severity === "VIOLATION"
              ? "text-red-300"
              : "text-amber-300"
          }`}
        >
          <span className="mr-2 font-mono text-[10px] uppercase tracking-wider opacity-70">
            {v.ruleId.replaceAll("_", " ")}
          </span>
          {v.headline}
        </span>
        {!critical && (
          <span className="mt-0.5 shrink-0 text-[11px] text-zinc-500">
            {open ? "hide" : "evidence"}
          </span>
        )}
      </button>
      {open && (
        <div className="mt-2 space-y-2 border-t border-white/5 pt-2">
          <p className="text-[12px] leading-relaxed text-zinc-400">{v.detail}</p>
          <pre className="overflow-x-auto rounded bg-black/40 p-2 font-mono text-[10px] leading-relaxed text-zinc-500">
            {JSON.stringify(v.evidence, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
