'use client';

import { useState } from 'react';
import { ConfidenceRating, ConfidenceCategory, CONFIDENCE_COLORS, categoryLabel } from './risk-desk-types';

interface SignalModifierProps {
  /** The confidence rating for this signal direction (long or short) */
  confidence: ConfidenceRating;
  /** Signal direction — used for label colour */
  direction: 'LONG' | 'SHORT';
  /** Whether the assessment is stale */
  isStale?: boolean;
}

/**
 * Renders the signal modifier overlay on a signal card.
 * 
 * Visual treatment tiers:
 * - FULL_TRUST: Minimal — score shown on hover only
 * - PROCEED_WITH_CAUTION: Subtle amber border, details on expand
 * - REDUCED_CONFIDENCE: Amber tint, details visible by default
 * - LOW_CONFIDENCE: Orange, desaturated card, modifier dominates
 * - STAND_ASIDE: Full grey-out, STAND ASIDE label prominent
 */
export default function SignalModifier({ confidence, direction, isStale }: SignalModifierProps) {
  const [expanded, setExpanded] = useState(false);
  const colors = CONFIDENCE_COLORS[confidence.category];
  const tier = CONFIDENCE_TIERS[confidence.category];

  if (isStale) {
    return (
      <div style={{
        padding: '4px 8px',
        marginTop: '6px',
        fontSize: '7px',
        color: 'rgba(255,255,255,0.1)',
        letterSpacing: '0.5px',
        borderTop: '1px solid rgba(255,255,255,0.02)',
      }}>
        ⏸ Risk assessment stale — modifier inactive
      </div>
    );
  }

  // FULL_TRUST — minimal, hover only
  if (confidence.category === 'FULL_TRUST') {
    return (
      <div
        style={{
          padding: '3px 8px',
          marginTop: '4px',
          fontSize: '7px',
          color: 'rgba(255,255,255,0.08)',
          cursor: 'pointer',
          transition: 'color 0.15s ease',
        }}
        onMouseEnter={(e) => { (e.target as HTMLElement).style.color = 'rgba(255,255,255,0.2)'; }}
        onMouseLeave={(e) => { (e.target as HTMLElement).style.color = 'rgba(255,255,255,0.08)'; }}
        title={confidence.reasoning}
      >
        Risk desk: {confidence.score.toFixed(2)} · {categoryLabel(confidence.category)}
      </div>
    );
  }

  // STAND_ASIDE — prominent, grey-out
  if (confidence.category === 'STAND_ASIDE') {
    return (
      <div style={{
        marginTop: '6px',
        padding: '8px 10px',
        background: colors.bg,
        border: `1px solid ${colors.border}`,
        borderRadius: '4px',
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '4px',
        }}>
          <span style={{
            fontSize: '10px',
            fontWeight: 700,
            letterSpacing: '1.5px',
            color: colors.text,
          }}>
            ⊘ STAND ASIDE
          </span>
          <span style={{
            fontSize: '9px',
            fontWeight: 600,
            color: 'rgba(255,255,255,0.3)',
          }}>
            {confidence.score.toFixed(2)}
          </span>
        </div>
        <div style={{
          fontSize: '9px',
          color: 'rgba(255,255,255,0.35)',
          lineHeight: '1.5',
        }}>
          {confidence.reasoning}
        </div>
      </div>
    );
  }

  // PROCEED_WITH_CAUTION, REDUCED_CONFIDENCE, LOW_CONFIDENCE — tiered detail
  const showByDefault = confidence.category === 'REDUCED_CONFIDENCE' || confidence.category === 'LOW_CONFIDENCE';

  return (
    <div
      style={{
        marginTop: '6px',
        padding: '5px 8px',
        background: colors.bg,
        borderLeft: `2px solid ${colors.border}`,
        borderRadius: '2px',
        cursor: showByDefault ? 'default' : 'pointer',
      }}
      onClick={() => !showByDefault && setExpanded(!expanded)}
    >
      {/* Summary row — always visible */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{
            fontSize: '7px',
            fontWeight: 600,
            letterSpacing: '0.8px',
            color: colors.text,
            padding: '1px 4px',
            border: `1px solid ${colors.border}`,
            borderRadius: '2px',
          }}>
            {categoryLabel(confidence.category)}
          </span>
          <span style={{
            fontSize: '8px',
            color: direction === 'LONG' ? '#0dffa880' : '#ff4d6a80',
            fontWeight: 600,
          }}>
            {direction}
          </span>
        </div>

        <span style={{
          fontSize: '9px',
          fontWeight: 600,
          color: 'rgba(255,255,255,0.35)',
        }}>
          {confidence.score.toFixed(2)}
        </span>
      </div>

      {/* Reasoning — visible by default for REDUCED/LOW, expandable for CAUTION */}
      {(showByDefault || expanded) && (
        <div style={{
          marginTop: '4px',
          fontSize: '8px',
          color: 'rgba(255,255,255,0.3)',
          lineHeight: '1.5',
        }}>
          {confidence.reasoning}
        </div>
      )}

      {/* Expand hint for PROCEED_WITH_CAUTION */}
      {!showByDefault && !expanded && (
        <div style={{
          fontSize: '7px',
          color: 'rgba(255,255,255,0.06)',
          marginTop: '2px',
        }}>
          click to expand reasoning
        </div>
      )}
    </div>
  );
}

// ─── Card Wrapper ──────────────────────────────────────────
// Use this to wrap existing signal cards with tiered visual treatment

interface SignalCardWrapperProps {
  confidence: ConfidenceRating | null;
  isStale?: boolean;
  children: React.ReactNode;
}

/**
 * Wraps an existing signal card with the tiered visual treatment.
 * 
 * Usage:
 *   <SignalCardWrapper confidence={assessment?.signal_modifier.long_confidence}>
 *     <ExistingSignalCard ... />
 *   </SignalCardWrapper>
 */
export function SignalCardWrapper({ confidence, isStale, children }: SignalCardWrapperProps) {
  if (!confidence || isStale) {
    // No assessment active or stale — render card normally
    return <>{children}</>;
  }

  const tier = CONFIDENCE_TIERS[confidence.category];

  return (
    <div style={{
      position: 'relative',
      opacity: tier.opacity,
      filter: tier.filter,
      transition: 'all 0.2s ease',
    }}>
      {children}
    </div>
  );
}

// ─── Tier Definitions ──────────────────────────────────────

const CONFIDENCE_TIERS: Record<ConfidenceCategory, { opacity: number; filter: string }> = {
  FULL_TRUST:           { opacity: 1.0,  filter: 'none' },
  PROCEED_WITH_CAUTION: { opacity: 0.95, filter: 'none' },
  REDUCED_CONFIDENCE:   { opacity: 0.85, filter: 'none' },
  LOW_CONFIDENCE:       { opacity: 0.65, filter: 'saturate(0.6)' },
  STAND_ASIDE:          { opacity: 0.4,  filter: 'saturate(0.2)' },
};
