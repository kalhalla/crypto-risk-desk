// ─── Risk Assessment Types ─────────────────────────────────
// Matches the JSON schema from /api/risk-briefing

export type RiskLevel = 'LOW' | 'ELEVATED' | 'HIGH' | 'CRITICAL';
export type Regime = 'RISK_ON' | 'RISK_OFF' | 'UNCERTAIN' | 'CRISIS';
export type ConfidenceCategory = 'FULL_TRUST' | 'PROCEED_WITH_CAUTION' | 'REDUCED_CONFIDENCE' | 'LOW_CONFIDENCE' | 'STAND_ASIDE';

export interface ConfidenceRating {
  category: ConfidenceCategory;
  score: number;
  reasoning: string;
}

export interface RiskAssessment {
  risk_level: RiskLevel;
  risk_score: number;
  confidence: 'LOW' | 'MEDIUM' | 'HIGH';
  regime: Regime;
  headline: string;
  crypto_impact: {
    direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'CHAOTIC';
    magnitude: 'MINOR' | 'MODERATE' | 'MAJOR';
    reasoning: string;
  };
  macro_assessment: {
    oil: { level: string; note: string };
    yields: { level: string; note: string };
    dollar: { level: string; note: string };
    equities: { level: string; note: string };
    gold: { level: string; note: string };
    vix: { level: string; note: string };
  };
  signal_modifier: {
    long_confidence: ConfidenceRating;
    short_confidence: ConfidenceRating;
    recommended_risk_mode: string;
    summary: string;
  };
  key_events: Array<{
    event: string;
    crypto_relevance: 'HIGH' | 'MEDIUM' | 'LOW';
    timeframe: 'IMMEDIATE' | 'THIS_WEEK' | 'THIS_MONTH';
  }>;
  expires_at: string;
}

// ─── Macro Data Types ──────────────────────────────────────

export interface MacroDataPoint {
  price: number;
  change: number;
  change_pct: number;
  prev_close: number;
  label: string;
  prefix?: string;
  suffix?: string;
  updated_at: string;
  market_state: string;
}

export interface MacroData {
  success: boolean;
  data: Record<string, MacroDataPoint>;
  market_status: string;
  timestamp: number;
  error?: string;
}

// ─── Colour & Style Constants ──────────────────────────────

export const RISK_COLORS: Record<RiskLevel, { bg: string; border: string; text: string; glow: string }> = {
  LOW:      { bg: 'rgba(13,255,168,0.04)', border: 'rgba(13,255,168,0.15)', text: '#0dffa8', glow: 'none' },
  ELEVATED: { bg: 'rgba(251,191,36,0.06)', border: 'rgba(251,191,36,0.25)', text: '#fbbf24', glow: 'none' },
  HIGH:     { bg: 'rgba(249,115,22,0.06)', border: 'rgba(249,115,22,0.3)',  text: '#f97316', glow: 'none' },
  CRITICAL: { bg: 'rgba(239,68,68,0.08)',  border: 'rgba(239,68,68,0.4)',   text: '#ef4444', glow: '0 0 20px rgba(239,68,68,0.15)' },
};

export const CONFIDENCE_COLORS: Record<ConfidenceCategory, { border: string; bg: string; text: string }> = {
  FULL_TRUST:            { border: 'transparent',            bg: 'transparent',              text: 'rgba(255,255,255,0.3)' },
  PROCEED_WITH_CAUTION:  { border: 'rgba(251,191,36,0.25)', bg: 'rgba(251,191,36,0.03)',    text: '#fbbf24' },
  REDUCED_CONFIDENCE:    { border: 'rgba(251,191,36,0.4)',  bg: 'rgba(251,191,36,0.05)',    text: '#fbbf24' },
  LOW_CONFIDENCE:        { border: 'rgba(249,115,22,0.4)',  bg: 'rgba(249,115,22,0.05)',    text: '#f97316' },
  STAND_ASIDE:           { border: 'rgba(239,68,68,0.3)',   bg: 'rgba(239,68,68,0.04)',     text: '#ef4444' },
};

// ─── Helpers ───────────────────────────────────────────────

export function formatTimeUntil(isoDate: string): string {
  const diff = new Date(isoDate).getTime() - Date.now();
  if (diff <= 0) return 'STALE';
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function formatTimeSince(isoDate: string): string {
  const diff = Date.now() - new Date(isoDate).getTime();
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  if (hours > 0) return `${hours}h ${mins}m ago`;
  return `${mins}m ago`;
}

export function isStale(assessment: RiskAssessment): boolean {
  return new Date(assessment.expires_at).getTime() <= Date.now();
}

export function categoryLabel(cat: ConfidenceCategory): string {
  return cat.replace(/_/g, ' ');
}
