import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// Yahoo Finance symbols mapped to our macro keys
const SYMBOLS: Record<string, { yahoo: string; label: string; prefix?: string; suffix?: string }> = {
  oil_wti:    { yahoo: 'CL=F',     label: 'WTI Crude',    prefix: '$' },
  oil_brent:  { yahoo: 'BZ=F',     label: 'Brent Crude',  prefix: '$' },
  gold:       { yahoo: 'GC=F',     label: 'Gold',         prefix: '$' },
  silver:     { yahoo: 'SI=F',     label: 'Silver',       prefix: '$' },
  dxy:        { yahoo: 'DX-Y.NYB', label: 'Dollar Index' },
  vix:        { yahoo: '^VIX',     label: 'VIX' },
  spx:        { yahoo: '^GSPC',    label: 'S&P 500' },
  yield_10y:  { yahoo: '^TNX',     label: '10Y Yield',    suffix: '%' },
  yield_30y:  { yahoo: '^TYX',     label: '30Y Yield',    suffix: '%' },
};

interface MacroDataPoint {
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

async function fetchYahooQuotes(): Promise<Record<string, MacroDataPoint>> {
  const symbolList = Object.values(SYMBOLS).map(s => s.yahoo).join(',');
  
  // Yahoo Finance v8 quote endpoint — public, no API key required
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(Object.values(SYMBOLS)[0].yahoo)}?interval=1d&range=1d`;
  
  // Use the v7 quote endpoint for batch quotes — more reliable for multiple symbols
  const quoteUrl = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(symbolList)}`;
  
  const res = await fetch(quoteUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    },
    cache: 'no-store',
  });

  if (!res.ok) {
    // Fallback: try v6 endpoint
    const fallbackUrl = `https://query2.finance.yahoo.com/v6/finance/quote?symbols=${encodeURIComponent(symbolList)}`;
    const fallbackRes = await fetch(fallbackUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      cache: 'no-store',
    });
    
    if (!fallbackRes.ok) {
      throw new Error(`Yahoo Finance API returned ${res.status} (primary) and ${fallbackRes.status} (fallback)`);
    }
    
    return parseYahooResponse(await fallbackRes.json());
  }

  return parseYahooResponse(await res.json());
}

function parseYahooResponse(data: any): Record<string, MacroDataPoint> {
  const results: Record<string, MacroDataPoint> = {};
  const quotes = data?.quoteResponse?.result || [];

  for (const [key, config] of Object.entries(SYMBOLS)) {
    const quote = quotes.find((q: any) => q.symbol === config.yahoo);
    
    if (!quote) {
      // Symbol not found in response — skip rather than error
      continue;
    }

    const price = quote.regularMarketPrice ?? 0;
    const prevClose = quote.regularMarketPreviousClose ?? quote.previousClose ?? price;
    const change = quote.regularMarketChange ?? (price - prevClose);
    const changePct = quote.regularMarketChangePercent ?? (prevClose ? ((price - prevClose) / prevClose) * 100 : 0);

    // Determine market state
    let marketState = 'CLOSED';
    const state = (quote.marketState || '').toUpperCase();
    if (state === 'REGULAR') marketState = 'OPEN';
    else if (state === 'PRE') marketState = 'PRE_MARKET';
    else if (state === 'POST' || state === 'POSTPOST') marketState = 'AFTER_HOURS';

    results[key] = {
      price: Math.round(price * 100) / 100,
      change: Math.round(change * 100) / 100,
      change_pct: Math.round(changePct * 100) / 100,
      prev_close: Math.round(prevClose * 100) / 100,
      label: config.label,
      prefix: config.prefix,
      suffix: config.suffix,
      updated_at: quote.regularMarketTime
        ? new Date(quote.regularMarketTime * 1000).toISOString()
        : new Date().toISOString(),
      market_state: marketState,
    };
  }

  return results;
}

// Determine overall market status from individual quotes
function deriveMarketStatus(data: Record<string, MacroDataPoint>): string {
  const states = Object.values(data).map(d => d.market_state);
  if (states.includes('OPEN')) return 'OPEN';
  if (states.includes('PRE_MARKET')) return 'PRE_MARKET';
  if (states.includes('AFTER_HOURS')) return 'AFTER_HOURS';
  return 'CLOSED';
}

export async function GET() {
  try {
    const data = await fetchYahooQuotes();
    const marketStatus = deriveMarketStatus(data);

    return NextResponse.json({
      success: true,
      data,
      market_status: marketStatus,
      symbol_count: Object.keys(data).length,
      timestamp: Date.now(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Unknown error fetching macro data',
        data: {},
        market_status: 'UNKNOWN',
        timestamp: Date.now(),
      },
      { status: 502 }
    );
  }
}
