/**
 * Rule engine fixture tests. Run: npx tsx tests/ruleEngine.test.ts
 *
 * The canonical case is the documented SOL sequence: short stopped out at a
 * loss, same-direction re-entry within hours, thesis articulated after the
 * fill. The engine must name it.
 */

import {
  runRuleEngine,
  replayFills,
  countEntriesToday,
  type Position,
  type OpenOrder,
  type Fill,
} from "../app/lib/ruleEngine";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}`, extra ?? "");
  }
}

const NOW = new Date("2026-06-11T15:00:00Z");
const EQUITY = { marginEquityUsd: 5000 };

const stopOrder = (
  symbol: string,
  side: "buy" | "sell",
  stopPrice: number,
  size: number
): OpenOrder => ({
  orderId: `o-${symbol}-${stopPrice}`,
  symbol,
  side,
  orderType: "stp",
  stopPrice,
  limitPrice: null,
  unfilledSize: size,
  reduceOnly: true,
});

// ---------------------------------------------------------------------------
console.log("\n1. NAKED_POSITION");
{
  const positions: Position[] = [
    { symbol: "PF_SOLUSD", side: "long", size: 10, entryPrice: 168, markPrice: 167, fillTime: "2026-06-11T09:00:00Z" },
  ];
  const r1 = runRuleEngine(positions, [], [], EQUITY, NOW);
  check("no stop → CRITICAL", r1.status === "CRITICAL" && r1.violations.some(v => v.ruleId === "NAKED_POSITION" && v.severity === "CRITICAL"));

  const r2 = runRuleEngine(positions, [stopOrder("PF_SOLUSD", "sell", 164, 4)], [], EQUITY, NOW);
  check("partial stop → VIOLATION", r2.violations.some(v => v.ruleId === "NAKED_POSITION" && v.severity === "VIOLATION"));

  const r3 = runRuleEngine(positions, [stopOrder("PF_SOLUSD", "sell", 164, 10)], [], EQUITY, NOW);
  check("full stop → clean", r3.violations.every(v => v.ruleId !== "NAKED_POSITION"));
  check("stop coverage reported", r3.stops["PF_SOLUSD"]?.coversFullSize === true && r3.stops["PF_SOLUSD"]?.triggerPrice === 164);
  check("risk at stop computed", Math.abs((r3.stops["PF_SOLUSD"]?.riskAtStopUsd ?? 0) - 40) < 1e-9);
}

// ---------------------------------------------------------------------------
console.log("\n2. RISK_EXCEEDS_LIMIT (5% of margin equity)");
{
  const positions: Position[] = [
    { symbol: "PF_XBTUSD", side: "long", size: 0.1, entryPrice: 70000, markPrice: 70100, fillTime: "2026-06-11T09:00:00Z" },
  ];
  // risk = |70000 − 67000| × 0.1 = $300 = 6% of $5000 → violation
  const r1 = runRuleEngine(positions, [stopOrder("PF_XBTUSD", "sell", 67000, 0.1)], [], EQUITY, NOW);
  check("6% risk → VIOLATION", r1.violations.some(v => v.ruleId === "RISK_EXCEEDS_LIMIT"));

  // risk = |70000 − 68000| × 0.1 = $200 = 4% → clean
  const r2 = runRuleEngine(positions, [stopOrder("PF_XBTUSD", "sell", 68000, 0.1)], [], EQUITY, NOW);
  check("4% risk → clean", r2.violations.every(v => v.ruleId !== "RISK_EXCEEDS_LIMIT"));
}

// ---------------------------------------------------------------------------
console.log("\n3. Fill replay: realised PnL and episodes");
{
  const fills: Fill[] = [
    { fillId: "1", symbol: "PF_SOLUSD", side: "sell", size: 10, price: 170, fillTime: "2026-06-11T08:00:00Z" }, // open short
    { fillId: "2", symbol: "PF_SOLUSD", side: "buy", size: 10, price: 173, fillTime: "2026-06-11T10:00:00Z" },  // stopped out −30
  ];
  const { closedEpisodes } = replayFills(fills);
  check("one closed episode", closedEpisodes.length === 1);
  check("episode is a short", closedEpisodes[0]?.direction === "short");
  check("realised −30", Math.abs(closedEpisodes[0]?.realisedPnl - -30) < 1e-9, closedEpisodes[0]);
}

// ---------------------------------------------------------------------------
console.log("\n4. REVENGE_SIGNATURE — the canonical SOL sequence");
{
  const fills: Fill[] = [
    { fillId: "1", symbol: "PF_SOLUSD", side: "sell", size: 10, price: 170, fillTime: "2026-06-11T08:00:00Z" },
    { fillId: "2", symbol: "PF_SOLUSD", side: "buy", size: 10, price: 173, fillTime: "2026-06-11T10:00:00Z" }, // loss realised
    { fillId: "3", symbol: "PF_SOLUSD", side: "sell", size: 12, price: 171, fillTime: "2026-06-11T12:30:00Z" }, // re-entry, same direction, 2.5h later
  ];
  const positions: Position[] = [
    { symbol: "PF_SOLUSD", side: "short", size: 12, entryPrice: 171, markPrice: 171.5, fillTime: "2026-06-11T12:30:00Z" },
  ];
  const r = runRuleEngine(positions, [stopOrder("PF_SOLUSD", "buy", 175, 12)], fills, EQUITY, NOW);
  check("revenge → CRITICAL", r.violations.some(v => v.ruleId === "REVENGE_SIGNATURE" && v.severity === "CRITICAL"), r.violations.map(v => v.ruleId));
  check("post-loss entry also flagged", r.violations.some(v => v.ruleId === "TRADING_AFTER_LOSS"));
  check("status is CRITICAL", r.status === "CRITICAL");

  // Same re-entry but OPPOSITE direction → no revenge signature
  const fillsFlipped: Fill[] = [
    fills[0], fills[1],
    { fillId: "3", symbol: "PF_SOLUSD", side: "buy", size: 12, price: 171, fillTime: "2026-06-11T12:30:00Z" },
  ];
  const posLong: Position[] = [
    { symbol: "PF_SOLUSD", side: "long", size: 12, entryPrice: 171, markPrice: 171.5, fillTime: "2026-06-11T12:30:00Z" },
  ];
  const r2 = runRuleEngine(posLong, [stopOrder("PF_SOLUSD", "sell", 167, 12)], fillsFlipped, EQUITY, NOW);
  check("opposite direction → no revenge flag", r2.violations.every(v => v.ruleId !== "REVENGE_SIGNATURE"));

  // Re-entry 7h later → outside the 6h window
  const fillsLate: Fill[] = [
    fills[0], fills[1],
    { fillId: "3", symbol: "PF_SOLUSD", side: "sell", size: 12, price: 171, fillTime: "2026-06-11T17:30:00Z" },
  ];
  const rLate = runRuleEngine([], [], fillsLate, EQUITY, new Date("2026-06-11T18:00:00Z"));
  check("7h later → no revenge flag", rLate.violations.every(v => v.ruleId !== "REVENGE_SIGNATURE"));
}

// ---------------------------------------------------------------------------
console.log("\n5. DAILY_TRADE_LIMIT");
{
  const fills: Fill[] = [
    { fillId: "1", symbol: "PF_XBTUSD", side: "buy", size: 0.1, price: 70000, fillTime: "2026-06-11T08:00:00Z" },
    { fillId: "2", symbol: "PF_XBTUSD", side: "sell", size: 0.1, price: 70200, fillTime: "2026-06-11T09:00:00Z" }, // close +20
    { fillId: "3", symbol: "PF_ETHUSD", side: "buy", size: 1, price: 3800, fillTime: "2026-06-11T11:00:00Z" },
  ];
  const { events } = replayFills(fills);
  check("two entries counted", countEntriesToday(events, NOW) === 2);

  const r = runRuleEngine([], [], fills, EQUITY, NOW);
  check("2/2 → WATCH", r.violations.some(v => v.ruleId === "DAILY_TRADE_LIMIT" && v.severity === "WATCH"));

  const fills3: Fill[] = [
    ...fills,
    { fillId: "4", symbol: "PF_ETHUSD", side: "sell", size: 1, price: 3810, fillTime: "2026-06-11T12:00:00Z" },
    { fillId: "5", symbol: "PF_SUIUSD", side: "buy", size: 100, price: 4.2, fillTime: "2026-06-11T13:00:00Z" },
  ];
  const r3 = runRuleEngine([], [], fills3, EQUITY, NOW);
  check("3 entries → VIOLATION", r3.violations.some(v => v.ruleId === "DAILY_TRADE_LIMIT" && v.severity === "VIOLATION"));

  // Split fill: same symbol/direction within 60s is ONE entry
  const splitFills: Fill[] = [
    { fillId: "1", symbol: "PF_XBTUSD", side: "buy", size: 0.05, price: 70000, fillTime: "2026-06-11T08:00:00Z" },
    { fillId: "2", symbol: "PF_XBTUSD", side: "buy", size: 0.05, price: 70001, fillTime: "2026-06-11T08:00:30Z" },
  ];
  const { events: splitEvents } = replayFills(splitFills);
  check("split fill is one entry", countEntriesToday(splitEvents, NOW) === 1);
}

// ---------------------------------------------------------------------------
console.log("\n6. ADDING_TO_LOSER");
{
  const fills: Fill[] = [
    { fillId: "1", symbol: "PF_SUIUSD", side: "buy", size: 100, price: 4.5, fillTime: "2026-06-11T08:00:00Z" },
    { fillId: "2", symbol: "PF_SUIUSD", side: "buy", size: 100, price: 4.3, fillTime: "2026-06-11T11:00:00Z" }, // scale-in lower
  ];
  const positions: Position[] = [
    { symbol: "PF_SUIUSD", side: "long", size: 200, entryPrice: 4.4, markPrice: 4.25, fillTime: "2026-06-11T08:00:00Z" },
  ];
  const r = runRuleEngine(positions, [stopOrder("PF_SUIUSD", "sell", 4.18, 200)], fills, EQUITY, NOW);
  check("underwater scale-in → VIOLATION", r.violations.some(v => v.ruleId === "ADDING_TO_LOSER"), r.violations.map(v => v.ruleId));
}

// ---------------------------------------------------------------------------
console.log("\n7. Clean day stays clean");
{
  const fills: Fill[] = [
    { fillId: "1", symbol: "PF_XBTUSD", side: "buy", size: 0.05, price: 70000, fillTime: "2026-06-11T08:00:00Z" },
  ];
  const positions: Position[] = [
    { symbol: "PF_XBTUSD", side: "long", size: 0.05, entryPrice: 70000, markPrice: 70300, fillTime: "2026-06-11T08:00:00Z" },
  ];
  const r = runRuleEngine(positions, [stopOrder("PF_XBTUSD", "sell", 68500, 0.05)], fills, EQUITY, NOW);
  check("one compliant trade → CLEAN", r.status === "CLEAN", r.violations);
  check("trades today = 1", r.tradesToday === 1);
}

// ---------------------------------------------------------------------------
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
