'use client';

import { useState, useEffect, useCallback } from 'react';
import RiskBanner from './components/RiskBanner';
import MacroStrip from './components/MacroStrip';
import IntelBrief from './components/IntelBrief';
import SignalModifier, { SignalCardWrapper } from './components/SignalModifier';
import type { RiskAssessment, MacroDataPoint } from './components/risk-desk-types';
import { isStale } from './components/risk-desk-types';

// ─── Config ────────────────────────────────────────────────
const PAIR_CONFIG = [
  { symbol: 'BTC', kraken: 'pf_xbtusd', name: 'Bitcoin' },
  { symbol: 'ETH', kraken: 'pf_ethusd', name: 'Ethereum' },
  { symbol: 'SOL', kraken: 'pf_solusd', name: 'Solana' },
  { symbol: 'XRP', kraken: 'pf_xrpusd', name: 'Ripple' },
  { symbol: 'LINK', kraken: 'pf_linkusd', name: 'Chainlink' },
  { symbol: 'DOGE', kraken: 'pf_dogeusd', name: 'Dogecoin' },
  { symbol: 'AVAX', kraken: 'pf_avaxusd', name: 'Avalanche' },
  { symbol: 'ADA', kraken: 'pf_adausd', name: 'Cardano' },
  { symbol: 'DOT', kraken: 'pf_dotusd', name: 'Polkadot' },
  { symbol: 'LTC', kraken: 'pf_ltcusd', name: 'Litecoin' },
  { symbol: 'UNI', kraken: 'pf_uniusd', name: 'Uniswap' },
  { symbol: 'ATOM', kraken: 'pf_atomusd', name: 'Cosmos' },
  { symbol: 'APT', kraken: 'pf_aptusd', name: 'Aptos' },
  { symbol: 'ARB', kraken: 'pf_arbusd', name: 'Arbitrum' },
  { symbol: 'SUI', kraken: 'pf_suiusd', name: 'Sui' },
];

const Z_THRESHOLD = 2.0;
const ALL_SYMBOLS = PAIR_CONFIG.map(p => p.symbol).join(',');

const RISK_MODES: Record<string, { risk: number; lev: number; color: string; bg: string }> = {
  LOW:    { risk: 1,  lev: 3,  color: '#60a5fa', bg: 'rgba(96,165,250,0.1)' },
  MEDIUM: { risk: 3,  lev: 7,  color: '#fbbf24', bg: 'rgba(251,191,36,0.1)' },
  HIGH:   { risk: 5,  lev: 10, color: '#f97316', bg: 'rgba(249,115,22,0.1)' },
  ULTRA:  { risk: 10, lev: 15, color: '#ef4444', bg: 'rgba(239,68,68,0.1)' },
};

// ─── Types ─────────────────────────────────────────────────
interface TickerData {
  price: number;
  fundingRate: number;
  fundingRatePrediction: number;
  openInterest: number;
  volume24h: number;
  change24h: number;
  suspended: boolean;
}

interface FundingData {
  zScore: number | null;
  mean: number;
  std: number;
  count: number;
  latestRate: number | null;
}

interface Signal {
  symbol: string;
  name: string;
  price: number;
  fundingRate: number;
  zScore: number | null;
  signal: 'LONG' | 'SHORT' | 'NEUTRAL';
  change24h: number;
  openInterest: number;
  volume24h: number;
  suspended: boolean;
}

// ─── Helpers ───────────────────────────────────────────────
const fP = (n: number) => n >= 1000 ? '$' + n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '$' + n.toFixed(4);
const fF = (n: number) => (n >= 0 ? '+' : '') + (n * 100).toFixed(4) + '%';
const fZ = (z: number | null) => z === null ? '—' : (z >= 0 ? '+' : '') + z.toFixed(2) + 'σ';
const fPct = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(2) + '%';

// ─── Main Component ────────────────────────────────────────
export default function Dashboard() {
  // Existing state
  const [tickers, setTickers] = useState<Record<string, TickerData>>({});
  const [funding, setFunding] = useState<Record<string, FundingData>>({});
  const [riskMode, setRiskMode] = useState('LOW');
  const [signalMode, setSignalMode] = useState<'UNION' | 'CONFLUENCE'>('UNION');
  const [error, setError] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const [expandedCard, setExpandedCard] = useState<string | null>(null);

  // Risk Desk state
  const [riskAssessment, setRiskAssessment] = useState<RiskAssessment | null>(null);
  const [riskProcessedAt, setRiskProcessedAt] = useState<string>('');
  const [macroData, setMacroData] = useState<Record<string, MacroDataPoint>>({});

  // ─── Data Fetching ─────────────────────────────────────
  const fetchTickers = useCallback(async () => {
    try {
      const res = await fetch('/api/tickers');
      const data = await res.json();
      if (data.success) {
        setTickers(data.tickers);
        setLastUpdate(Date.now());
        setError(null);
      }
    } catch (err) {
      setError('Failed to fetch tickers');
    }
  }, []);

  const fetchFunding = useCallback(async () => {
    try {
      const res = await fetch(`/api/funding?symbols=${ALL_SYMBOLS}&limit=100`);
      const data = await res.json();
      if (data.success) {
        setFunding(data.data);
      }
    } catch {}
  }, []);

  const fetchMacro = useCallback(async () => {
    try {
      const res = await fetch('/api/macro');
      const data = await res.json();
      if (data.success) setMacroData(data.data);
    } catch {}
  }, []);

  useEffect(() => {
    fetchTickers();
    fetchFunding();
    fetchMacro();
    const tickerInterval = setInterval(fetchTickers, 15000);
    const fundingInterval = setInterval(fetchFunding, 300000);
    const macroInterval = setInterval(fetchMacro, 60000);
    return () => {
      clearInterval(tickerInterval);
      clearInterval(fundingInterval);
      clearInterval(macroInterval);
    };
  }, [fetchTickers, fetchFunding, fetchMacro]);

  // ─── Risk Desk Handlers ────────────────────────────────
  const handleAssessment = useCallback((assessment: RiskAssessment, processedAt: string) => {
    setRiskAssessment(assessment);
    setRiskProcessedAt(processedAt);
  }, []);

  const clearAssessment = useCallback(() => {
    setRiskAssessment(null);
    setRiskProcessedAt('');
  }, []);

  // ─── Build Signals ─────────────────────────────────────
  const signals: Signal[] = PAIR_CONFIG.map(pair => {
    const ticker = tickers[pair.kraken];
    const fund = funding[pair.symbol];
    const zScore = fund?.zScore ?? null;

    let signal: 'LONG' | 'SHORT' | 'NEUTRAL' = 'NEUTRAL';
    if (zScore !== null) {
      if (zScore <= -Z_THRESHOLD) signal = 'LONG';
      if (zScore >= Z_THRESHOLD) signal = 'SHORT';
    }

    return {
      symbol: pair.symbol,
      name: pair.name,
      price: ticker?.price || 0,
      fundingRate: ticker?.fundingRate || 0,
      zScore,
      signal,
      change24h: ticker?.change24h || 0,
      openInterest: ticker?.openInterest || 0,
      volume24h: ticker?.volume24h || 0,
      suspended: ticker?.suspended || !ticker,
    };
  });

  const activeSignals = signals.filter(s => s.signal !== 'NEUTRAL');
  const activeSignalLabels = activeSignals.map(s => `${s.symbol}_${s.signal}`);

  // Sort: active signals first, then by Z-score magnitude
  const sortedSignals = [...signals].sort((a, b) => {
    if (a.signal !== 'NEUTRAL' && b.signal === 'NEUTRAL') return -1;
    if (a.signal === 'NEUTRAL' && b.signal !== 'NEUTRAL') return 1;
    return Math.abs(b.zScore || 0) - Math.abs(a.zScore || 0);
  });

  const risk = RISK_MODES[riskMode];
  const btcPrice = tickers['pf_xbtusd']?.price || null;
  const assessmentStale = riskAssessment ? isStale(riskAssessment) : false;

  // ─── Render ────────────────────────────────────────────
  return (
    <div style={{
      minHeight: '100vh',
      background: '#05080f',
      color: '#c8d6e5',
      fontFamily: "'IBM Plex Mono', 'Courier New', monospace",
      position: 'relative',
    }}>
      {/* Background atmosphere */}
      <div style={{
        position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none',
        background: 'radial-gradient(ellipse 80% 50% at 20% 80%, rgba(0,40,80,0.12) 0%, transparent 70%), radial-gradient(ellipse 60% 40% at 85% 15%, rgba(13,255,168,0.02) 0%, transparent 60%)',
      }} />
      <div style={{
        position: 'fixed', inset: 0, zIndex: 1, pointerEvents: 'none', opacity: 0.025,
        background: 'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(255,255,255,0.03) 2px, rgba(255,255,255,0.03) 4px)',
      }} />

      <div style={{ position: 'relative', zIndex: 2 }}>
        {/* ═══ HEADER ═══ */}
        <header style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '10px 20px',
          borderBottom: '1px solid rgba(13,255,168,0.06)',
          background: 'rgba(5,8,15,0.85)',
          backdropFilter: 'blur(16px)',
          flexWrap: 'wrap', gap: '8px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{ fontSize: '18px', letterSpacing: '-0.5px', fontWeight: 700 }}>
              <span style={{ color: '#0dffa8' }}>🐋</span>
              <span style={{ color: 'rgba(255,255,255,0.65)', marginLeft: '6px' }}>CRYPTO</span>
              <span style={{ color: 'rgba(255,255,255,0.2)' }}>RISK DESK</span>
            </div>

            {/* Risk mode selector */}
            <div style={{ display: 'flex', gap: '1px' }}>
              {Object.entries(RISK_MODES).map(([mode, cfg]) => (
                <button key={mode} onClick={() => setRiskMode(mode)} style={{
                  padding: '3px 10px', fontSize: '8px', fontWeight: 600,
                  letterSpacing: '1px', border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                  background: riskMode === mode ? cfg.bg : 'transparent',
                  color: riskMode === mode ? cfg.color : 'rgba(255,255,255,0.12)',
                  borderRadius: '3px', transition: 'all 0.15s ease',
                }}>
                  {mode}
                </button>
              ))}
            </div>

            {/* Signal mode toggle */}
            <div style={{ display: 'flex', gap: '1px' }}>
              {(['UNION', 'CONFLUENCE'] as const).map(mode => (
                <button key={mode} onClick={() => setSignalMode(mode)} style={{
                  padding: '3px 10px', fontSize: '8px', fontWeight: 600,
                  letterSpacing: '1px', border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                  background: signalMode === mode ? 'rgba(13,255,168,0.08)' : 'transparent',
                  color: signalMode === mode ? '#0dffa8' : 'rgba(255,255,255,0.12)',
                  borderRadius: '3px', transition: 'all 0.15s ease',
                }}>
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {/* Risk desk status */}
            {!riskAssessment && (
              <span style={{ fontSize: '8px', color: 'rgba(255,255,255,0.08)', letterSpacing: '0.5px' }}>
                Risk desk: standby
              </span>
            )}

            {/* Intel Brief button */}
            <IntelBrief
              onAssessment={handleAssessment}
              currentBtcPrice={btcPrice}
              activeSignals={activeSignalLabels}
              macroData={macroData}
            />

            {/* Data status */}
            <div style={{
              fontSize: '8px', color: 'rgba(255,255,255,0.1)',
              display: 'flex', alignItems: 'center', gap: '6px',
            }}>
              {error ? (
                <span style={{ color: 'rgba(239,68,68,0.5)' }}>{error}</span>
              ) : (
                <>
                  <div style={{
                    width: '4px', height: '4px', borderRadius: '50%', background: '#0dffa8',
                    boxShadow: '0 0 6px rgba(13,255,168,0.3)',
                    animation: 'pulse 3s ease-in-out infinite',
                  }} />
                  <span>{lastUpdate ? new Date(lastUpdate).toLocaleTimeString() : '—'}</span>
                </>
              )}
            </div>
          </div>
        </header>

        {/* ═══ RISK BANNER ═══ */}
        {riskAssessment && (
          <RiskBanner
            assessment={riskAssessment}
            processedAt={riskProcessedAt}
            onClear={clearAssessment}
          />
        )}

        {/* ═══ MACRO STRIP ═══ */}
        <MacroStrip assessment={riskAssessment} />

        {/* ═══ ACTIVE SIGNALS SUMMARY ═══ */}
        {activeSignals.length > 0 && (
          <div style={{
            padding: '8px 20px',
            borderBottom: '1px solid rgba(255,255,255,0.03)',
            background: 'rgba(5,8,15,0.4)',
            display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap',
          }}>
            <span style={{ fontSize: '8px', fontWeight: 600, color: 'rgba(255,255,255,0.15)', letterSpacing: '1px' }}>
              ACTIVE ({activeSignals.length})
            </span>
            {activeSignals.map(s => (
              <span key={s.symbol} style={{
                fontSize: '9px', fontWeight: 600, letterSpacing: '0.5px',
                padding: '2px 8px', borderRadius: '3px',
                background: s.signal === 'LONG' ? 'rgba(13,255,168,0.06)' : 'rgba(255,77,106,0.06)',
                color: s.signal === 'LONG' ? '#0dffa8' : '#ff4d6a',
                border: `1px solid ${s.signal === 'LONG' ? 'rgba(13,255,168,0.15)' : 'rgba(255,77,106,0.15)'}`,
              }}>
                {s.symbol} {s.signal} {fZ(s.zScore)}
              </span>
            ))}
          </div>
        )}

        {/* ═══ SIGNAL GRID ═══ */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
          gap: '1px',
          padding: '1px',
          background: 'rgba(255,255,255,0.02)',
        }}>
          {sortedSignals.map(s => {
            const isActive = s.signal !== 'NEUTRAL';
            const isExpanded = expandedCard === s.symbol;
            const direction = s.signal === 'LONG' ? 'LONG' : s.signal === 'SHORT' ? 'SHORT' : null;

            // Get the relevant confidence for this signal's direction
            const confidence = direction && riskAssessment
              ? (direction === 'LONG'
                ? riskAssessment.signal_modifier.long_confidence
                : riskAssessment.signal_modifier.short_confidence)
              : null;

            return (
              <SignalCardWrapper
                key={s.symbol}
                confidence={confidence}
                isStale={assessmentStale}
              >
                <div
                  onClick={() => setExpandedCard(isExpanded ? null : s.symbol)}
                  style={{
                    padding: '14px 16px',
                    background: '#05080f',
                    cursor: 'pointer',
                    borderLeft: isActive
                      ? `2px solid ${s.signal === 'LONG' ? 'rgba(13,255,168,0.4)' : 'rgba(255,77,106,0.4)'}`
                      : '2px solid transparent',
                    transition: 'all 0.15s ease',
                    animation: isActive ? 'fadeIn 0.3s ease' : 'none',
                  }}
                >
                  {/* Card header */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{
                        fontSize: '13px', fontWeight: 700,
                        color: s.suspended ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.7)',
                      }}>
                        {s.symbol}
                      </span>
                      <span style={{ fontSize: '8px', color: 'rgba(255,255,255,0.12)' }}>{s.name}</span>
                      {isActive && (
                        <span style={{
                          fontSize: '8px', fontWeight: 700, letterSpacing: '1px',
                          padding: '1px 6px', borderRadius: '2px',
                          background: s.signal === 'LONG' ? 'rgba(13,255,168,0.1)' : 'rgba(255,77,106,0.1)',
                          color: s.signal === 'LONG' ? '#0dffa8' : '#ff4d6a',
                        }}>
                          {s.signal}
                        </span>
                      )}
                    </div>
                    <span style={{
                      fontSize: '12px', fontWeight: 500,
                      color: s.suspended ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.5)',
                    }}>
                      {s.price > 0 ? fP(s.price) : '—'}
                    </span>
                  </div>

                  {/* Metrics row */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: '16px' }}>
                      {/* Funding rate */}
                      <div>
                        <div style={{ fontSize: '7px', color: 'rgba(255,255,255,0.1)', letterSpacing: '0.5px', marginBottom: '2px' }}>FUNDING</div>
                        <div style={{
                          fontSize: '10px', fontWeight: 500,
                          color: s.fundingRate >= 0 ? '#ff4d6a' : '#0dffa8',
                        }}>
                          {fF(s.fundingRate)}
                        </div>
                      </div>

                      {/* Z-score */}
                      <div>
                        <div style={{ fontSize: '7px', color: 'rgba(255,255,255,0.1)', letterSpacing: '0.5px', marginBottom: '2px' }}>Z-SCORE</div>
                        <div style={{
                          fontSize: '10px', fontWeight: 600,
                          color: s.zScore === null ? 'rgba(255,255,255,0.08)'
                            : Math.abs(s.zScore) >= Z_THRESHOLD
                              ? (s.zScore < 0 ? '#0dffa8' : '#ff4d6a')
                              : 'rgba(255,255,255,0.25)',
                        }}>
                          {fZ(s.zScore)}
                        </div>
                      </div>

                      {/* 24h change */}
                      <div>
                        <div style={{ fontSize: '7px', color: 'rgba(255,255,255,0.1)', letterSpacing: '0.5px', marginBottom: '2px' }}>24H</div>
                        <div style={{
                          fontSize: '10px', fontWeight: 500,
                          color: s.change24h >= 0 ? '#0dffa880' : '#ff4d6a80',
                        }}>
                          {fPct(s.change24h)}
                        </div>
                      </div>
                    </div>

                    {/* Z-score bar */}
                    <div style={{
                      width: '60px', height: '4px', background: 'rgba(255,255,255,0.03)', borderRadius: '2px',
                      overflow: 'hidden', position: 'relative',
                    }}>
                      <div style={{
                        position: 'absolute',
                        left: '50%',
                        width: s.zScore ? `${Math.min(Math.abs(s.zScore) / 3 * 50, 50)}%` : '0%',
                        height: '100%',
                        background: s.zScore === null ? 'transparent'
                          : s.zScore < 0 ? '#0dffa8' : '#ff4d6a',
                        opacity: 0.6,
                        transform: s.zScore && s.zScore < 0 ? 'translateX(-100%)' : 'none',
                        borderRadius: '2px',
                        transition: 'width 0.3s ease',
                      }} />
                    </div>
                  </div>

                  {/* Signal modifier overlay */}
                  {isActive && confidence && riskAssessment && (
                    <SignalModifier
                      confidence={confidence}
                      direction={direction!}
                      isStale={assessmentStale}
                    />
                  )}

                  {/* Expanded details */}
                  {isExpanded && (
                    <div style={{
                      marginTop: '10px', paddingTop: '10px',
                      borderTop: '1px solid rgba(255,255,255,0.03)',
                      display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px',
                      fontSize: '9px',
                    }}>
                      <div>
                        <span style={{ color: 'rgba(255,255,255,0.1)' }}>OI: </span>
                        <span style={{ color: 'rgba(255,255,255,0.35)' }}>
                          {s.openInterest > 0 ? s.openInterest.toLocaleString() : '—'}
                        </span>
                      </div>
                      <div>
                        <span style={{ color: 'rgba(255,255,255,0.1)' }}>Vol 24h: </span>
                        <span style={{ color: 'rgba(255,255,255,0.35)' }}>
                          {s.volume24h > 0 ? '$' + Math.round(s.volume24h).toLocaleString() : '—'}
                        </span>
                      </div>
                      {isActive && (
                        <>
                          <div style={{ gridColumn: '1 / -1', paddingTop: '4px', borderTop: '1px solid rgba(255,255,255,0.02)' }}>
                            <span style={{ color: 'rgba(255,255,255,0.1)' }}>Position sizing ({riskMode}): </span>
                          </div>
                          <div>
                            <span style={{ color: 'rgba(255,255,255,0.1)' }}>Risk: </span>
                            <span style={{ color: risk.color }}>{risk.risk}%</span>
                          </div>
                          <div>
                            <span style={{ color: 'rgba(255,255,255,0.1)' }}>Leverage: </span>
                            <span style={{ color: risk.color }}>{risk.lev}x</span>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </SignalCardWrapper>
            );
          })}
        </div>

        {/* ═══ FOOTER ═══ */}
        <div style={{
          padding: '12px 20px',
          borderTop: '1px solid rgba(255,255,255,0.02)',
          fontSize: '8px', color: 'rgba(255,255,255,0.06)',
          display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px',
        }}>
          <span>Prices: Kraken Futures (15s) · Z-Scores: Bybit (5min) · Macro: Yahoo Finance (60s) · Window: 30 periods · Threshold: ±{Z_THRESHOLD}σ</span>
          <span>Risk desk: {riskAssessment ? (assessmentStale ? 'stale' : 'active') : 'standby'} · Intel: Claude Sonnet</span>
        </div>
      </div>
    </div>
  );
}
