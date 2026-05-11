'use client';

import { useState } from 'react';
import { RiskAssessment, RISK_COLORS, isStale, formatTimeUntil, formatTimeSince, categoryLabel } from './risk-desk-types';

interface RiskBannerProps {
  assessment: RiskAssessment;
  processedAt: string;
  onClear: () => void;
}

export default function RiskBanner({ assessment, processedAt, onClear }: RiskBannerProps) {
  const [expanded, setExpanded] = useState(false);
  const stale = isStale(assessment);

  // If stale, override to ELEVATED styling regardless of original level
  const displayLevel = stale ? 'ELEVATED' : assessment.risk_level;
  const colors = RISK_COLORS[displayLevel];

  const regimeEmoji: Record<string, string> = {
    RISK_ON: '🟢', RISK_OFF: '🔴', UNCERTAIN: '🟡', CRISIS: '🔴',
  };

  return (
    <div style={{
      padding: '8px 20px',
      background: colors.bg,
      borderBottom: `1px solid ${colors.border}`,
      boxShadow: colors.glow,
      fontFamily: 'inherit',
      animation: assessment.risk_level === 'CRITICAL' && !stale ? 'pulse-border 2s ease-in-out infinite' : 'none',
    }}>
      {/* Main banner row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'pointer',
          gap: '12px',
        }}
        onClick={() => setExpanded(!expanded)}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
          {/* Risk level badge */}
          <span style={{
            fontSize: '9px',
            fontWeight: 700,
            letterSpacing: '1.5px',
            color: colors.text,
            padding: '2px 8px',
            border: `1px solid ${colors.border}`,
            borderRadius: '3px',
            whiteSpace: 'nowrap',
          }}>
            {stale ? 'STALE' : assessment.risk_level}
          </span>

          {/* Regime indicator */}
          <span style={{ fontSize: '10px' }}>
            {regimeEmoji[assessment.regime] || '⚪'}
          </span>

          {/* Headline */}
          <span style={{
            fontSize: '10px',
            color: stale ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.55)',
            fontWeight: 400,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flex: 1,
          }}>
            {assessment.headline}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
          {/* Crypto impact direction */}
          <span style={{
            fontSize: '8px',
            fontWeight: 600,
            letterSpacing: '0.5px',
            color: assessment.crypto_impact.direction === 'BULLISH' ? '#0dffa8'
              : assessment.crypto_impact.direction === 'BEARISH' ? '#ff4d6a'
              : assessment.crypto_impact.direction === 'CHAOTIC' ? '#fbbf24'
              : 'rgba(255,255,255,0.2)',
          }}>
            {assessment.crypto_impact.direction} · {assessment.crypto_impact.magnitude}
          </span>

          {/* Timing */}
          <span style={{
            fontSize: '8px',
            color: stale ? 'rgba(239,68,68,0.5)' : 'rgba(255,255,255,0.15)',
            whiteSpace: 'nowrap',
          }}>
            {stale
              ? `Expired ${formatTimeSince(assessment.expires_at)}`
              : `Expires: ${formatTimeUntil(assessment.expires_at)}`
            }
          </span>

          {/* Expand indicator */}
          <span style={{
            fontSize: '8px',
            color: 'rgba(255,255,255,0.1)',
            transform: expanded ? 'rotate(180deg)' : 'none',
            transition: 'transform 0.15s ease',
          }}>
            ▼
          </span>

          {/* Clear button */}
          <button
            onClick={(e) => { e.stopPropagation(); onClear(); }}
            style={{
              background: 'none',
              border: '1px solid rgba(255,255,255,0.06)',
              borderRadius: '3px',
              color: 'rgba(255,255,255,0.15)',
              fontSize: '8px',
              padding: '1px 6px',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            ✕
          </button>
        </div>
      </div>

      {/* Expanded details */}
      {expanded && (
        <div style={{
          marginTop: '10px',
          paddingTop: '10px',
          borderTop: `1px solid ${colors.border}`,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
          gap: '12px',
        }}>
          {/* Crypto impact */}
          <div>
            <div style={{ fontSize: '8px', fontWeight: 600, color: 'rgba(255,255,255,0.2)', letterSpacing: '1px', marginBottom: '4px' }}>
              CRYPTO IMPACT
            </div>
            <div style={{ fontSize: '9px', color: 'rgba(255,255,255,0.45)', lineHeight: '1.6' }}>
              {assessment.crypto_impact.reasoning}
            </div>
          </div>

          {/* Signal modifiers */}
          <div>
            <div style={{ fontSize: '8px', fontWeight: 600, color: 'rgba(255,255,255,0.2)', letterSpacing: '1px', marginBottom: '4px' }}>
              SIGNAL CONFIDENCE
            </div>
            <div style={{ display: 'flex', gap: '12px' }}>
              <div>
                <span style={{ fontSize: '8px', color: '#0dffa8', fontWeight: 600 }}>LONG</span>
                <span style={{ fontSize: '8px', color: 'rgba(255,255,255,0.2)', margin: '0 4px' }}>
                  {categoryLabel(assessment.signal_modifier.long_confidence.category)}
                </span>
                <span style={{ fontSize: '9px', color: 'rgba(255,255,255,0.4)', fontWeight: 600 }}>
                  {assessment.signal_modifier.long_confidence.score.toFixed(2)}
                </span>
              </div>
              <div>
                <span style={{ fontSize: '8px', color: '#ff4d6a', fontWeight: 600 }}>SHORT</span>
                <span style={{ fontSize: '8px', color: 'rgba(255,255,255,0.2)', margin: '0 4px' }}>
                  {categoryLabel(assessment.signal_modifier.short_confidence.category)}
                </span>
                <span style={{ fontSize: '9px', color: 'rgba(255,255,255,0.4)', fontWeight: 600 }}>
                  {assessment.signal_modifier.short_confidence.score.toFixed(2)}
                </span>
              </div>
            </div>
            <div style={{ fontSize: '9px', color: 'rgba(255,255,255,0.35)', marginTop: '4px', lineHeight: '1.5' }}>
              {assessment.signal_modifier.summary}
            </div>
          </div>

          {/* Key events */}
          {assessment.key_events.length > 0 && (
            <div>
              <div style={{ fontSize: '8px', fontWeight: 600, color: 'rgba(255,255,255,0.2)', letterSpacing: '1px', marginBottom: '4px' }}>
                KEY EVENTS
              </div>
              {assessment.key_events.slice(0, 5).map((e, i) => (
                <div key={i} style={{
                  fontSize: '9px',
                  color: 'rgba(255,255,255,0.4)',
                  lineHeight: '1.6',
                  display: 'flex',
                  gap: '6px',
                }}>
                  <span style={{
                    fontSize: '7px',
                    fontWeight: 600,
                    color: e.crypto_relevance === 'HIGH' ? '#ff4d6a' : e.crypto_relevance === 'MEDIUM' ? '#fbbf24' : 'rgba(255,255,255,0.15)',
                    letterSpacing: '0.5px',
                    flexShrink: 0,
                    width: '14px',
                  }}>
                    {e.crypto_relevance === 'HIGH' ? '!!' : e.crypto_relevance === 'MEDIUM' ? '!' : '·'}
                  </span>
                  <span>{e.event}</span>
                  <span style={{ fontSize: '7px', color: 'rgba(255,255,255,0.12)', flexShrink: 0 }}>
                    {e.timeframe}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Meta */}
          <div style={{ fontSize: '7px', color: 'rgba(255,255,255,0.08)', gridColumn: '1 / -1' }}>
            Risk score: {assessment.risk_score}/100 · Confidence: {assessment.confidence} · 
            Regime: {assessment.regime} · Processed: {new Date(processedAt).toLocaleTimeString()} · 
            Recommended risk mode: {assessment.signal_modifier.recommended_risk_mode}
          </div>
        </div>
      )}

      {/* CSS for pulsing border animation */}
      <style>{`
        @keyframes pulse-border {
          0%, 100% { box-shadow: ${colors.glow}; }
          50% { box-shadow: 0 0 30px rgba(239,68,68,0.25); }
        }
      `}</style>
    </div>
  );
}
