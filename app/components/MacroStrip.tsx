'use client';

import { useState, useEffect, useCallback } from 'react';
import { MacroData, MacroDataPoint, RiskAssessment } from './risk-desk-types';

// Display order and which symbols to show in the strip
const DISPLAY_ORDER = ['oil_wti', 'oil_brent', 'gold', 'silver', 'dxy', 'vix', 'spx', 'yield_10y', 'yield_30y'];

// Short labels for the strip
const SHORT_LABELS: Record<string, string> = {
  oil_wti: 'WTI', oil_brent: 'BRENT', gold: 'GOLD', silver: 'SILVER',
  dxy: 'DXY', vix: 'VIX', spx: 'SPX', yield_10y: '10Y', yield_30y: '30Y',
};

// Map our macro keys to assessment keys
const ASSESSMENT_MAP: Record<string, string> = {
  oil_wti: 'oil', oil_brent: 'oil', gold: 'gold', silver: 'gold',
  dxy: 'dollar', vix: 'vix', spx: 'equities', yield_10y: 'yields', yield_30y: 'yields',
};

interface MacroStripProps {
  assessment: RiskAssessment | null;
}

export default function MacroStrip({ assessment }: MacroStripProps) {
  const [macroData, setMacroData] = useState<Record<string, MacroDataPoint>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [marketStatus, setMarketStatus] = useState<string>('UNKNOWN');
  const [expandedBadge, setExpandedBadge] = useState<string | null>(null);

  const fetchMacro = useCallback(async () => {
    try {
      const res = await fetch('/api/macro');
      const data: MacroData = await res.json();
      if (data.success) {
        setMacroData(data.data);
        setMarketStatus(data.market_status);
        setError(null);
      } else {
        setError(data.error || 'Failed to fetch macro data');
      }
    } catch (err) {
      setError('Network error fetching macro data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMacro();
    const interval = setInterval(fetchMacro, 60000); // 60s refresh
    return () => clearInterval(interval);
  }, [fetchMacro]);

  if (error && Object.keys(macroData).length === 0) {
    return (
      <div style={{
        padding: '6px 20px',
        background: 'rgba(239,68,68,0.04)',
        borderBottom: '1px solid rgba(239,68,68,0.1)',
        fontSize: '9px',
        color: 'rgba(239,68,68,0.6)',
        letterSpacing: '0.5px',
        fontFamily: 'inherit',
      }}>
        MACRO DATA UNAVAILABLE — {error}
      </div>
    );
  }

  if (loading) {
    return (
      <div style={{
        padding: '6px 20px',
        borderBottom: '1px solid rgba(255,255,255,0.03)',
        fontSize: '9px',
        color: 'rgba(255,255,255,0.1)',
        letterSpacing: '0.5px',
        fontFamily: 'inherit',
      }}>
        Loading macro data...
      </div>
    );
  }

  const isClosed = marketStatus === 'CLOSED';

  return (
    <div style={{
      padding: '5px 20px',
      borderBottom: '1px solid rgba(255,255,255,0.03)',
      background: 'rgba(5,8,15,0.6)',
      display: 'flex',
      alignItems: 'center',
      gap: '2px',
      flexWrap: 'wrap',
      fontFamily: 'inherit',
      position: 'relative',
    }}>
      {/* Market status indicator */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '4px',
        marginRight: '8px',
      }}>
        <div style={{
          width: '5px',
          height: '5px',
          borderRadius: '50%',
          background: isClosed ? 'rgba(255,255,255,0.1)' : '#0dffa8',
          boxShadow: isClosed ? 'none' : '0 0 6px rgba(13,255,168,0.3)',
          animation: isClosed ? 'none' : 'pulse 3s ease-in-out infinite',
        }} />
        <span style={{
          fontSize: '8px',
          letterSpacing: '1px',
          color: 'rgba(255,255,255,0.15)',
          textTransform: 'uppercase',
        }}>
          {marketStatus === 'OPEN' ? 'MKT' : marketStatus === 'PRE_MARKET' ? 'PRE' : marketStatus === 'AFTER_HOURS' ? 'AH' : 'CLOSED'}
        </span>
      </div>

      {/* Macro badges */}
      {DISPLAY_ORDER.map((key) => {
        const d = macroData[key];
        if (!d) return null;

        const isPositive = d.change_pct >= 0;
        const assessmentKey = ASSESSMENT_MAP[key];
        const qualitative = assessment?.macro_assessment?.[assessmentKey as keyof typeof assessment.macro_assessment];
        const isExpanded = expandedBadge === key;
        const isBadgeClosed = d.market_state === 'CLOSED';

        return (
          <div
            key={key}
            onClick={() => setExpandedBadge(isExpanded ? null : key)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '2px 8px',
              borderRadius: '3px',
              cursor: qualitative ? 'pointer' : 'default',
              background: isExpanded ? 'rgba(255,255,255,0.03)' : 'transparent',
              opacity: isBadgeClosed ? 0.4 : 1,
              transition: 'all 0.15s ease',
              position: 'relative',
            }}
          >
            {/* Clock icon for closed markets */}
            {isBadgeClosed && (
              <span style={{ fontSize: '7px', color: 'rgba(255,255,255,0.15)' }}>⏸</span>
            )}

            <span style={{
              fontSize: '8px',
              fontWeight: 600,
              color: 'rgba(255,255,255,0.25)',
              letterSpacing: '0.5px',
            }}>
              {SHORT_LABELS[key]}
            </span>

            <span style={{
              fontSize: '9px',
              fontWeight: 500,
              color: 'rgba(255,255,255,0.5)',
            }}>
              {d.prefix || ''}{d.price.toLocaleString(undefined, { maximumFractionDigits: 2 })}{d.suffix || ''}
            </span>

            <span style={{
              fontSize: '8px',
              fontWeight: 500,
              color: isPositive ? '#0dffa8' : '#ff4d6a',
            }}>
              {isPositive ? '↑' : '↓'}{Math.abs(d.change_pct).toFixed(1)}%
            </span>

            {/* Qualitative overlay badge from intelligence assessment */}
            {qualitative && (
              <span style={{
                fontSize: '7px',
                fontWeight: 600,
                padding: '0 3px',
                borderRadius: '2px',
                background: qualitative.level === 'NORMAL' || qualitative.level === 'CALM' || qualitative.level === 'NEUTRAL'
                  ? 'rgba(255,255,255,0.03)'
                  : qualitative.level === 'SPIKE' || qualitative.level === 'PANIC' || qualitative.level === 'FLIGHT_TO_SAFETY' || qualitative.level === 'STRESS'
                    ? 'rgba(239,68,68,0.1)'
                    : 'rgba(251,191,36,0.08)',
                color: qualitative.level === 'NORMAL' || qualitative.level === 'CALM' || qualitative.level === 'NEUTRAL'
                  ? 'rgba(255,255,255,0.15)'
                  : qualitative.level === 'SPIKE' || qualitative.level === 'PANIC' || qualitative.level === 'FLIGHT_TO_SAFETY' || qualitative.level === 'STRESS'
                    ? 'rgba(239,68,68,0.7)'
                    : 'rgba(251,191,36,0.6)',
                letterSpacing: '0.5px',
              }}>
                {qualitative.level}
              </span>
            )}

            {/* Expanded note tooltip */}
            {isExpanded && qualitative && (
              <div style={{
                position: 'absolute',
                top: '100%',
                left: '0',
                marginTop: '4px',
                padding: '6px 10px',
                background: 'rgba(15,20,35,0.95)',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: '4px',
                zIndex: 100,
                minWidth: '200px',
                maxWidth: '300px',
                fontSize: '9px',
                lineHeight: '1.5',
                color: 'rgba(255,255,255,0.5)',
                backdropFilter: 'blur(12px)',
              }}>
                <div style={{ fontWeight: 600, color: 'rgba(255,255,255,0.3)', marginBottom: '2px', letterSpacing: '0.5px' }}>
                  {d.label} — {qualitative.level}
                </div>
                {qualitative.note}
              </div>
            )}

            {/* Separator */}
            {key !== DISPLAY_ORDER[DISPLAY_ORDER.length - 1] && (
              <span style={{
                color: 'rgba(255,255,255,0.05)',
                margin: '0 2px',
                fontSize: '8px',
              }}>·</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
