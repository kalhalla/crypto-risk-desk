'use client';

import { useState, useCallback } from 'react';
import { RiskAssessment, MacroDataPoint } from './risk-desk-types';

interface IntelBriefProps {
  onAssessment: (assessment: RiskAssessment, processedAt: string) => void;
  currentBtcPrice: number | null;
  activeSignals: string[];
  macroData: Record<string, MacroDataPoint>;
}

export default function IntelBrief({ onAssessment, currentBtcPrice, activeSignals, macroData }: IntelBriefProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [briefingText, setBriefingText] = useState('');
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastRaw, setLastRaw] = useState<string | null>(null);

  const processBriefing = useCallback(async () => {
    if (briefingText.trim().length < 50) {
      setError('Briefing too short — paste at least a paragraph of intelligence.');
      return;
    }

    setProcessing(true);
    setError(null);
    setLastRaw(null);

    // Build macro snapshot from live data
    const macroSnapshot: Record<string, number> = {};
    if (macroData.oil_wti) macroSnapshot.oil_wti = macroData.oil_wti.price;
    if (macroData.oil_brent) macroSnapshot.oil_brent = macroData.oil_brent.price;
    if (macroData.gold) macroSnapshot.gold = macroData.gold.price;
    if (macroData.vix) macroSnapshot.vix = macroData.vix.price;
    if (macroData.spx) macroSnapshot.spx_change = macroData.spx.change_pct;
    if (macroData.yield_30y) macroSnapshot.yield_30y = macroData.yield_30y.price;
    if (macroData.dxy) macroSnapshot.dxy = macroData.dxy.price;

    try {
      const res = await fetch('/api/risk-briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          briefing_text: briefingText,
          current_btc_price: currentBtcPrice,
          active_signals: activeSignals,
          macro_snapshot: Object.keys(macroSnapshot).length > 0 ? macroSnapshot : undefined,
        }),
      });

      const data = await res.json();

      if (!data.success) {
        setError(data.error || 'Failed to process briefing');
        if (data.raw) setLastRaw(data.raw);
        return;
      }

      onAssessment(data.assessment, data.processed_at);
      setIsOpen(false);
      setBriefingText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setProcessing(false);
    }
  }, [briefingText, currentBtcPrice, activeSignals, macroData, onAssessment]);

  // Hide on mobile — assessment display only
  return (
    <>
      {/* Toggle button — always visible on desktop */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '3px 10px',
          background: isOpen ? 'rgba(13,255,168,0.08)' : 'transparent',
          border: `1px solid ${isOpen ? 'rgba(13,255,168,0.15)' : 'rgba(255,255,255,0.04)'}`,
          borderRadius: '4px',
          color: isOpen ? '#0dffa8' : 'rgba(255,255,255,0.2)',
          fontSize: '9px',
          fontWeight: 600,
          letterSpacing: '1px',
          cursor: 'pointer',
          fontFamily: 'inherit',
          transition: 'all 0.15s ease',
        }}
      >
        📡 INTEL BRIEF
      </button>

      {/* Panel — collapsible */}
      {isOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          right: 0,
          width: '480px',
          maxWidth: '100vw',
          height: '100vh',
          background: 'rgba(8,12,24,0.98)',
          borderLeft: '1px solid rgba(255,255,255,0.06)',
          backdropFilter: 'blur(20px)',
          zIndex: 1000,
          display: 'flex',
          flexDirection: 'column',
          fontFamily: 'inherit',
          animation: 'slideIn 0.15s ease-out',
        }}>
          {/* Header */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 20px',
            borderBottom: '1px solid rgba(255,255,255,0.04)',
          }}>
            <div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: 'rgba(255,255,255,0.5)', letterSpacing: '0.5px' }}>
                Intelligence Briefing
              </div>
              <div style={{ fontSize: '8px', color: 'rgba(255,255,255,0.12)', marginTop: '2px' }}>
                Paste raw geopolitical intelligence · Claude analyses · Risk assessment generated
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              style={{
                background: 'none',
                border: '1px solid rgba(255,255,255,0.06)',
                borderRadius: '4px',
                color: 'rgba(255,255,255,0.2)',
                fontSize: '10px',
                padding: '4px 10px',
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              ✕ Close
            </button>
          </div>

          {/* Textarea */}
          <div style={{ flex: 1, padding: '16px 20px', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <textarea
              value={briefingText}
              onChange={(e) => setBriefingText(e.target.value)}
              placeholder="Paste daily digest, news briefing, or intelligence report here..."
              style={{
                flex: 1,
                width: '100%',
                background: 'rgba(255,255,255,0.015)',
                border: '1px solid rgba(255,255,255,0.04)',
                borderRadius: '6px',
                color: 'rgba(255,255,255,0.6)',
                fontSize: '10px',
                lineHeight: '1.7',
                padding: '14px',
                resize: 'none',
                fontFamily: "'IBM Plex Mono', monospace",
                outline: 'none',
              }}
              onFocus={(e) => {
                e.target.style.borderColor = 'rgba(13,255,168,0.15)';
              }}
              onBlur={(e) => {
                e.target.style.borderColor = 'rgba(255,255,255,0.04)';
              }}
            />

            {/* Character count */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: '8px',
              fontSize: '8px',
              color: 'rgba(255,255,255,0.1)',
            }}>
              <span>{briefingText.length.toLocaleString()} characters</span>
              <span>
                {currentBtcPrice ? `BTC: $${currentBtcPrice.toLocaleString()}` : ''}{' '}
                {activeSignals.length > 0 ? `· ${activeSignals.length} active signals` : ''}
              </span>
            </div>
          </div>

          {/* Error display */}
          {error && (
            <div style={{
              margin: '0 20px',
              padding: '8px 12px',
              background: 'rgba(239,68,68,0.06)',
              border: '1px solid rgba(239,68,68,0.15)',
              borderRadius: '4px',
              fontSize: '9px',
              color: 'rgba(239,68,68,0.7)',
              lineHeight: '1.5',
            }}>
              {error}
              {lastRaw && (
                <details style={{ marginTop: '6px' }}>
                  <summary style={{ cursor: 'pointer', color: 'rgba(239,68,68,0.4)' }}>Raw response</summary>
                  <pre style={{ marginTop: '4px', fontSize: '8px', color: 'rgba(255,255,255,0.2)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                    {lastRaw}
                  </pre>
                </details>
              )}
            </div>
          )}

          {/* Action bar */}
          <div style={{
            padding: '14px 20px',
            borderTop: '1px solid rgba(255,255,255,0.04)',
            display: 'flex',
            gap: '10px',
            alignItems: 'center',
          }}>
            <button
              onClick={processBriefing}
              disabled={processing || briefingText.trim().length < 50}
              style={{
                flex: 1,
                padding: '10px',
                background: processing
                  ? 'rgba(13,255,168,0.04)'
                  : briefingText.trim().length < 50
                    ? 'rgba(255,255,255,0.02)'
                    : 'rgba(13,255,168,0.1)',
                border: `1px solid ${
                  processing
                    ? 'rgba(13,255,168,0.1)'
                    : briefingText.trim().length < 50
                      ? 'rgba(255,255,255,0.04)'
                      : 'rgba(13,255,168,0.25)'
                }`,
                borderRadius: '6px',
                color: processing
                  ? 'rgba(13,255,168,0.4)'
                  : briefingText.trim().length < 50
                    ? 'rgba(255,255,255,0.15)'
                    : '#0dffa8',
                fontSize: '10px',
                fontWeight: 600,
                letterSpacing: '1px',
                cursor: processing || briefingText.trim().length < 50 ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit',
                transition: 'all 0.15s ease',
              }}
            >
              {processing ? '⟳ PROCESSING...' : '▸ PROCESS BRIEFING'}
            </button>

            <button
              onClick={() => setBriefingText('')}
              style={{
                padding: '10px 16px',
                background: 'transparent',
                border: '1px solid rgba(255,255,255,0.04)',
                borderRadius: '6px',
                color: 'rgba(255,255,255,0.15)',
                fontSize: '9px',
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Slide-in animation */}
      <style>{`
        @keyframes slideIn {
          from { transform: translateX(100%); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
      `}</style>
    </>
  );
}
