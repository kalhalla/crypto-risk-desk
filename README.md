# CRD Account Awareness Layer (Phase 1) — Integration Notes

Drop-in files for the existing Crypto Risk Desk Next.js 14 repo. Read-only.
No order placement exists anywhere in this code, by design.

## Files → where they go

```
app/lib/krakenFuturesAuth.ts      → app/lib/
app/lib/ruleEngine.ts             → app/lib/
app/api/account/route.ts          → app/api/account/
app/components/PositionsPanel.tsx → app/components/
app/components/DisciplineStrip.tsx→ app/components/
tests/ruleEngine.test.ts          → tests/ (run: npx tsx tests/ruleEngine.test.ts)
```

No new dependencies. Auth uses Node's crypto; components use Tailwind classes
consistent with a dark dashboard.

## Setup (Step 2 of the build sequence)

1. Kraken Futures → Settings → API → Create Key → **Read Only**. Not Full Access.
2. Vercel → Project → Settings → Environment Variables:
   - `KRAKEN_FUTURES_API_KEY`
   - `KRAKEN_FUTURES_API_SECRET`
   No `NEXT_PUBLIC_` prefix. Ever.
3. Add to the dashboard page, directly below the risk banner:

```tsx
import DisciplineStrip from "@/app/components/DisciplineStrip";
import PositionsPanel from "@/app/components/PositionsPanel";

<DisciplineStrip />
<PositionsPanel />
```

4. **Verify the permission boundary** (spec §10 step 2): with the key live,
   attempt a manual `sendorder` call with it via curl. It must be rejected.
   Confirm the boundary exists before trusting it.

## What to verify against the live account

- Field-name assumptions worth eyeballing on first run: `/accounts` shape
  differs between multi-collateral ("flex") and single-collateral wallets.
  `extractEquity()` handles both paths defensively; check the equity figure
  on screen against the Kraken UI on day one.
- Stop detection matches `orderType` ∈ {stp, stop, trailing_stop} on the
  reduce side. If you use take-profit-only exits, those deliberately do NOT
  count as stops.
- Linear (PF_) contracts assumed for PnL/risk maths. PI_ inverse contracts
  would need a contract-value adjustment — flagged, not built.

## Tunables

All in one place — `RULES` in `app/lib/ruleEngine.ts`:

```ts
MAX_RISK_PCT: 5.0
DAILY_TRADE_LIMIT: 2
REVENGE_WINDOW_HOURS: 6
DAY_BOUNDARY: "UTC"
```

The three open decisions from spec §11 live here. Change the constant, the
engine follows. The fixture tests pin current behaviour — rerun after tuning.

## Known limits (honest list)

- `/fills` returns recent fills (~last 100). A hyperactive day far beyond
  that would undercount; at a 2-trade limit this is theoretical.
- Realised PnL is reconstructed from fills (average-cost, excludes fees and
  funding). Good enough for rule detection; not an accounting system.
- The 30s poll runs while the dashboard is open. Closed laptop = no
  monitoring. Push notifications are a V2 candidate, deliberately.
