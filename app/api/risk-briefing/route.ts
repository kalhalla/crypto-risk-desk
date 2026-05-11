import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 30; // Allow up to 30s for Claude API response

// ─── Types ─────────────────────────────────────────────────
interface ConfidenceRating {
  category: 'FULL_TRUST' | 'PROCEED_WITH_CAUTION' | 'REDUCED_CONFIDENCE' | 'LOW_CONFIDENCE' | 'STAND_ASIDE';
  score: number;
  reasoning: string;
}

interface MacroAssessment {
  level: string;
  note: string;
}

export interface RiskAssessment {
  risk_level: 'LOW' | 'ELEVATED' | 'HIGH' | 'CRITICAL';
  risk_score: number;
  confidence: 'LOW' | 'MEDIUM' | 'HIGH';
  regime: 'RISK_ON' | 'RISK_OFF' | 'UNCERTAIN' | 'CRISIS';
  headline: string;
  crypto_impact: {
    direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'CHAOTIC';
    magnitude: 'MINOR' | 'MODERATE' | 'MAJOR';
    reasoning: string;
  };
  macro_assessment: {
    oil: MacroAssessment;
    yields: MacroAssessment;
    dollar: MacroAssessment;
    equities: MacroAssessment;
    gold: MacroAssessment;
    vix: MacroAssessment;
  };
  signal_modifier: {
    long_confidence: ConfidenceRating;
    short_confidence: ConfidenceRating;
    recommended_risk_mode: 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA' | 'STAND_ASIDE';
    summary: string;
  };
  key_events: Array<{
    event: string;
    crypto_relevance: 'HIGH' | 'MEDIUM' | 'LOW';
    timeframe: 'IMMEDIATE' | 'THIS_WEEK' | 'THIS_MONTH';
  }>;
  expires_at: string;
}

// ─── Prompt ────────────────────────────────────────────────
function buildPrompt(
  briefingText: string,
  btcPrice: number | null,
  activeSignals: string[],
  macroSnapshot: Record<string, number> | null
): string {
  let context = '';
  if (btcPrice) context += `\nCurrent BTC price: $${btcPrice.toLocaleString()}`;
  if (activeSignals.length > 0) context += `\nActive quantitative signals: ${activeSignals.join(', ')}`;
  if (macroSnapshot) {
    context += '\nLive macro snapshot:';
    for (const [key, val] of Object.entries(macroSnapshot)) {
      context += `\n  ${key}: ${val}`;
    }
  }

  return `You are a geopolitical risk analyst for a cryptocurrency trading desk. You receive raw intelligence briefings and live macro data, and produce structured risk assessments.

Your job is REGIME IDENTIFICATION, not prediction. You classify the current environment so the trader knows whether to trust quantitative signals, reduce position size, or stand aside entirely.

Given the following intelligence briefing and context, produce a JSON risk assessment with this exact structure:

{
  "risk_level": "LOW" | "ELEVATED" | "HIGH" | "CRITICAL",
  "risk_score": 0-100,
  "confidence": "LOW" | "MEDIUM" | "HIGH",
  "regime": "RISK_ON" | "RISK_OFF" | "UNCERTAIN" | "CRISIS",
  "headline": "One sentence summary of the dominant risk factor",
  "crypto_impact": {
    "direction": "BULLISH" | "BEARISH" | "NEUTRAL" | "CHAOTIC",
    "magnitude": "MINOR" | "MODERATE" | "MAJOR",
    "reasoning": "2-3 sentences explaining the transmission mechanism from geopolitics to crypto"
  },
  "macro_assessment": {
    "oil": { "level": "NORMAL" | "ELEVATED" | "SPIKE", "note": "..." },
    "yields": { "level": "NORMAL" | "ELEVATED" | "STRESS", "note": "..." },
    "dollar": { "level": "STRONG" | "NEUTRAL" | "WEAK", "note": "..." },
    "equities": { "level": "RISK_ON" | "NEUTRAL" | "RISK_OFF", "note": "..." },
    "gold": { "level": "NORMAL" | "ELEVATED" | "FLIGHT_TO_SAFETY", "note": "..." },
    "vix": { "level": "CALM" | "ELEVATED" | "FEAR" | "PANIC", "note": "..." }
  },
  "signal_modifier": {
    "long_confidence": {
      "category": "FULL_TRUST" | "PROCEED_WITH_CAUTION" | "REDUCED_CONFIDENCE" | "LOW_CONFIDENCE" | "STAND_ASIDE",
      "score": 0.0-1.0,
      "reasoning": "Why long signals should be trusted or discounted"
    },
    "short_confidence": {
      "category": "FULL_TRUST" | "PROCEED_WITH_CAUTION" | "REDUCED_CONFIDENCE" | "LOW_CONFIDENCE" | "STAND_ASIDE",
      "score": 0.0-1.0,
      "reasoning": "Why short signals should be trusted or discounted"
    },
    "recommended_risk_mode": "LOW" | "MEDIUM" | "HIGH" | "ULTRA" | "STAND_ASIDE",
    "summary": "One sentence on asymmetric risk between longs and shorts"
  },
  "key_events": [
    {
      "event": "Short description",
      "crypto_relevance": "HIGH" | "MEDIUM" | "LOW",
      "timeframe": "IMMEDIATE" | "THIS_WEEK" | "THIS_MONTH"
    }
  ],
  "expires_at": "ISO timestamp — when this assessment goes stale"
}

CONFIDENCE CATEGORY RANGES:
- FULL_TRUST: 0.80 – 1.00
- PROCEED_WITH_CAUTION: 0.60 – 0.79
- REDUCED_CONFIDENCE: 0.40 – 0.59
- LOW_CONFIDENCE: 0.20 – 0.39
- STAND_ASIDE: 0.00 – 0.19

RULES:
- Be direct. No hedging language. State the assessment.
- "CHAOTIC" direction means the environment is too unstable for directional conviction.
- Long and short confidence are INDEPENDENT. A crisis can be bearish for longs but supportive for shorts.
- Place the exact score within the category range based on specifics. Two REDUCED_CONFIDENCE situations can score 0.42 vs 0.58.
- Set expires_at dynamically based on how fast the situation is evolving. Active military conflict = 4-6 hours. Slow macro grind = 24 hours. Weekend with no catalysts = 36 hours.
- Cross-reference the briefing narrative against the live macro snapshot. Flag discrepancies.
- "STAND_ASIDE" is a valid recommendation. Not every environment is tradeable.
- Respond ONLY with the JSON object. No preamble, no markdown fences, no explanation.

${context}

INTELLIGENCE BRIEFING:
${briefingText}`;
}

// ─── Handler ───────────────────────────────────────────────
export async function POST(request: NextRequest) {
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      { success: false, error: 'ANTHROPIC_API_KEY not configured' },
      { status: 500 }
    );
  }

  let body: {
    briefing_text: string;
    current_btc_price?: number;
    active_signals?: string[];
    macro_snapshot?: Record<string, number>;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON in request body' },
      { status: 400 }
    );
  }

  if (!body.briefing_text || body.briefing_text.trim().length < 50) {
    return NextResponse.json(
      { success: false, error: 'Briefing text too short (minimum 50 characters)' },
      { status: 400 }
    );
  }

  // Truncate extremely long briefings to stay within token budget
  const briefingText = body.briefing_text.slice(0, 15000);

  const prompt = buildPrompt(
    briefingText,
    body.current_btc_price || null,
    body.active_signals || [],
    body.macro_snapshot || null
  );

  try {
    const claudeRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1500,
        messages: [
          { role: 'user', content: prompt },
        ],
      }),
    });

    if (!claudeRes.ok) {
      const errText = await claudeRes.text();
      console.error('Claude API error:', claudeRes.status, errText);
      return NextResponse.json(
        { success: false, error: `Claude API returned ${claudeRes.status}` },
        { status: 502 }
      );
    }

    const claudeData = await claudeRes.json();

    // Extract text content from Claude's response
    const textBlock = claudeData.content?.find((c: any) => c.type === 'text');
    if (!textBlock?.text) {
      return NextResponse.json(
        { success: false, error: 'No text in Claude response' },
        { status: 502 }
      );
    }

    // Parse JSON — strip markdown fences if Claude includes them despite instructions
    let jsonText = textBlock.text.trim();
    jsonText = jsonText.replace(/^```json?\s*/i, '').replace(/\s*```$/i, '');

    let assessment: RiskAssessment;
    try {
      assessment = JSON.parse(jsonText);
    } catch (parseErr) {
      console.error('Failed to parse Claude response as JSON:', jsonText.slice(0, 500));
      return NextResponse.json(
        { success: false, error: 'Claude returned invalid JSON', raw: jsonText.slice(0, 1000) },
        { status: 502 }
      );
    }

    // Basic validation
    if (!assessment.risk_level || !assessment.signal_modifier || !assessment.expires_at) {
      return NextResponse.json(
        { success: false, error: 'Claude response missing required fields', raw: jsonText.slice(0, 1000) },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      assessment,
      processed_at: new Date().toISOString(),
      input_length: briefingText.length,
    });
  } catch (err) {
    console.error('Risk briefing error:', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
