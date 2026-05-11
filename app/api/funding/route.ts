import { NextRequest, NextResponse } from 'next/server';

const BYBIT_URL = 'https://api.bybit.com/v5/market/funding/history';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// Bybit symbol mapping
const SYMBOL_MAP: Record<string, string> = {
  BTC: 'BTCUSDT', ETH: 'ETHUSDT', SOL: 'SOLUSDT', XRP: 'XRPUSDT',
  LINK: 'LINKUSDT', DOGE: 'DOGEUSDT', AVAX: 'AVAXUSDT', ADA: 'ADAUSDT',
  DOT: 'DOTUSDT', LTC: 'LTCUSDT', UNI: 'UNIUSDT', ATOM: 'ATOMUSDT',
  APT: 'APTUSDT', ARB: 'ARBUSDT', SUI: 'SUIUSDT',
};

function calculateZScore(rates: number[], window: number = 30): { zScore: number | null; mean: number; std: number } {
  if (rates.length < window) return { zScore: null, mean: 0, std: 0 };

  const recent = rates.slice(-window);
  const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
  const variance = recent.reduce((sum, r) => sum + Math.pow(r - mean, 2), 0) / recent.length;
  const std = Math.sqrt(variance);

  if (std === 0) return { zScore: 0, mean, std: 0 };

  const current = rates[rates.length - 1];
  const zScore = (current - mean) / std;

  return { zScore: Math.round(zScore * 1000) / 1000, mean, std };
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const symbols = (searchParams.get('symbols') || 'BTC,ETH,SOL').split(',').map(s => s.trim().toUpperCase());
  const limit = Math.min(parseInt(searchParams.get('limit') || '100'), 200);

  const results: Record<string, any> = {};

  for (const symbol of symbols) {
    const bybitSymbol = SYMBOL_MAP[symbol];
    if (!bybitSymbol) {
      results[symbol] = { error: `Unknown symbol: ${symbol}` };
      continue;
    }

    try {
      const url = `${BYBIT_URL}?category=linear&symbol=${bybitSymbol}&limit=${limit}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        cache: 'no-store',
      });

      if (!res.ok) {
        results[symbol] = { error: `Bybit returned ${res.status}` };
        continue;
      }

      const data = await res.json();

      if (data.retCode !== 0) {
        results[symbol] = { error: data.retMsg || 'Bybit API error' };
        continue;
      }

      const rawList = data.result?.list || [];
      // Bybit returns newest first — reverse for chronological order
      const rates = rawList.reverse().map((item: any) => ({
        rate: parseFloat(item.fundingRate),
        timestamp: parseInt(item.fundingRateTimestamp),
        price: parseFloat(item.markPrice || '0'),
      }));

      const rateValues = rates.map((r: any) => r.rate);
      const { zScore, mean, std } = calculateZScore(rateValues);

      results[symbol] = {
        symbol,
        bybitSymbol,
        rates,
        zScore,
        mean: Math.round(mean * 10000000) / 10000000,
        std: Math.round(std * 10000000) / 10000000,
        count: rates.length,
        latestRate: rates.length > 0 ? rates[rates.length - 1].rate : null,
        latestPrice: rates.length > 0 ? rates[rates.length - 1].price : null,
      };
    } catch (err) {
      results[symbol] = { error: err instanceof Error ? err.message : 'Fetch failed' };
    }

    // Small delay between requests to avoid rate limiting
    await new Promise(r => setTimeout(r, 50));
  }

  return NextResponse.json({
    success: true,
    data: results,
    timestamp: Date.now(),
  });
}
