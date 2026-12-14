import type {
  CandlePoint,
  ConsensusIndicator,
  ConsensusSignal,
  SignalMarker,
  TechnicalSummary,
} from "@/lib/api";

export const ASSET_SYMBOLS = ["XAU/USD", "XAG/USD", "BTC/USD", "EUR/USD", "QQQ"] as const;
export type AssetSymbol = (typeof ASSET_SYMBOLS)[number];
export const CHART_TIMEFRAMES = ["1H", "4H", "1D", "1W", "1Y"] as const;
export type ChartTimeframe = (typeof CHART_TIMEFRAMES)[number];

export interface AssetQuote {
  symbol: AssetSymbol;
  price: number;
  change: number;
  change_pct: number;
  source: string;
}

export interface TechnicalIndicators {
  rsi_14: number;
  macd: number;
  atr_14: number;
  sma_20: number | null;
  sma_50: number | null;
}

export interface AssetMarketContext {
  updated_at: string;
  cache_hit: boolean;
  quote: AssetQuote;
  candles: CandlePoint[];
  signal_markers: SignalMarker[];
  indicators: TechnicalIndicators;
  technical_summary: TechnicalSummary;
  momentum_score: number;
  signal: "BUY" | "SELL" | "HOLD";
}

interface Bar {
  time: number;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface YahooResult {
  bars: Bar[];
  price: number | null;
}

interface CacheEntry {
  timestamp: number;
  context: AssetMarketContext;
}

const cache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000;

const ASSET_CONFIG: Record<AssetSymbol, { yahoo: string }> = {
  "XAU/USD": { yahoo: "GC=F" },
  "XAG/USD": { yahoo: "SI=F" },
  "BTC/USD": { yahoo: "BTC-USD" },
  "EUR/USD": { yahoo: "EURUSD=X" },
  QQQ: { yahoo: "QQQ" },
};

function parseChartTime(raw: string): { time: number; date: string } {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return { time: Date.parse(`${raw}T00:00:00Z`) / 1000, date: raw };
  }
  const parsed = Date.parse(`${raw.replace(" ", "T")}Z`);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid candle timestamp: ${raw}`);
  return { time: parsed / 1000, date: new Date(parsed).toISOString().slice(0, 16).replace("T", " ") };
}

function validBars(bars: Bar[]): Bar[] {
  return bars
    .filter(
      (bar) =>
        Number.isFinite(bar.time) &&
        [bar.open, bar.high, bar.low, bar.close].every(Number.isFinite) &&
        bar.close > 0
    )
    .sort((a, b) => a.time - b.time)
    .filter((bar, index, list) => index === 0 || bar.time !== list[index - 1].time);
}

async function fetchTwelveData(
  symbol: AssetSymbol,
  interval: string,
  outputsize: number,
  apiKey: string
): Promise<{ bars: Bar[]; price: number | null; change: number | null; change_pct: number | null }> {
  if (!apiKey) throw new Error("Twelve Data API key is not configured.");
  const common = `symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(apiKey)}`;
  const [seriesResponse, quoteResponse] = await Promise.all([
    fetch(
      `https://api.twelvedata.com/time_series?${common}&interval=${interval}&outputsize=${outputsize}&timezone=UTC`,
      { cache: "no-store", signal: AbortSignal.timeout(12000) }
    ),
    fetch(`https://api.twelvedata.com/quote?${common}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    }).catch(() => null),
  ]);
  if (!seriesResponse.ok) throw new Error(`Twelve Data candles failed (${seriesResponse.status})`);
  const series = await seriesResponse.json();
  if (!Array.isArray(series?.values)) {
    throw new Error(String(series?.message || "Twelve Data returned no candles."));
  }
  const bars = validBars(
    series.values.map((row: Record<string, unknown>) => {
      const { time, date } = parseChartTime(String(row.datetime || ""));
      return {
        time,
        date,
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: Number(row.volume || 0),
      };
    })
  );
  const quote = quoteResponse?.ok ? await quoteResponse.json().catch(() => null) : null;
  const numberOrNull = (value: unknown): number | null => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };
  return {
    bars,
    price: numberOrNull(quote?.price ?? quote?.close),
    change: numberOrNull(quote?.change),
    change_pct: numberOrNull(quote?.percent_change),
  };
}

async function fetchYahoo(
  symbol: AssetSymbol,
  timeframe: ChartTimeframe
): Promise<YahooResult> {
  const interval =
    timeframe === "1H" || timeframe === "4H"
      ? "60m"
      : timeframe === "1Y"
      ? "1wk"
      : "1d";
  const range =
    timeframe === "1H"
      ? "3mo"
      : timeframe === "1W"
      ? "2y"
      : timeframe === "4H"
      ? "1y"
      : timeframe === "1D"
      ? "2y"
      : "5y";
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    ASSET_CONFIG[symbol].yahoo
  )}?range=${range}&interval=${interval}`;
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`Yahoo Finance candles failed (${response.status})`);
  const json = await response.json();
  const result = json?.chart?.result?.[0];
  if (!result) throw new Error(`Yahoo Finance returned no candles for ${symbol}.`);
  const timestamps: number[] = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const bars = validBars(
    timestamps.flatMap((timestamp, index) => {
      const open = quote.open?.[index];
      const high = quote.high?.[index];
      const low = quote.low?.[index];
      const close = quote.close?.[index];
      if ([open, high, low, close].some((value) => value == null)) return [];
      const date = new Date(timestamp * 1000);
      return [{
        time: timestamp,
        date: timeframe === "1H" || timeframe === "4H"
          ? date.toISOString().slice(0, 16).replace("T", " ")
          : date.toISOString().slice(0, 10),
        open: Number(open),
        high: Number(high),
        low: Number(low),
        close: Number(close),
        volume: Number(quote.volume?.[index] || 0),
      }];
    })
  );
  const price = Number(result.meta?.regularMarketPrice);
  if (timeframe === "4H") {
    const grouped: Bar[] = [];
    for (let index = 0; index < bars.length; index += 4) {
      const group = bars.slice(index, index + 4);
      if (group.length < 4) continue;
      grouped.push({
        time: group[0].time,
        date: group[0].date,
        open: group[0].open,
        high: Math.max(...group.map((bar) => bar.high)),
        low: Math.min(...group.map((bar) => bar.low)),
        close: group[group.length - 1].close,
        volume: group.reduce((total, bar) => total + bar.volume, 0),
      });
    }
    return { bars: grouped, price: Number.isFinite(price) ? price : null };
  }
  return { bars, price: Number.isFinite(price) ? price : null };
}

function ema(values: number[], period: number): number[] {
  const alpha = 2 / (period + 1);
  return values.reduce<number[]>((result, value, index) => {
    result.push(index === 0 ? value : alpha * value + (1 - alpha) * result[index - 1]);
    return result;
  }, []);
}

function calculateIndicators(bars: Bar[]) {
  const closes = bars.map((bar) => bar.close);
  const sma = (index: number, period: number): number | null => {
    if (index + 1 < period) return null;
    return closes.slice(index - period + 1, index + 1).reduce((sum, value) => sum + value, 0) / period;
  };
  const ema12 = ema(closes, 12);
  const ema26 = ema(closes, 26);
  const macdLine = closes.map((_, index) => ema12[index] - ema26[index]);
  const signalLine = ema(macdLine, 9);
  let averageGain: number | null = null;
  let averageLoss: number | null = null;
  let gainSeed = 0;
  let lossSeed = 0;
  let atr = 0;
  let atrSeed = 0;
  const enriched: CandlePoint[] = [];
  const indicatorRows: TechnicalIndicators[] = [];

  bars.forEach((bar, index) => {
    const previousClose = index > 0 ? closes[index - 1] : bar.close;
    const change = bar.close - previousClose;
    const gain = Math.max(change, 0);
    const loss = Math.max(-change, 0);
    const trueRange = Math.max(bar.high - bar.low, Math.abs(bar.high - previousClose), Math.abs(bar.low - previousClose));
    if (index > 0) {
      if (averageGain === null || averageLoss === null) {
        gainSeed += gain;
        lossSeed += loss;
        if (index === 14) {
          averageGain = gainSeed / 14;
          averageLoss = lossSeed / 14;
        }
      } else {
        averageGain = (averageGain * 13 + gain) / 14;
        averageLoss = (averageLoss * 13 + loss) / 14;
      }
    }
    if (index < 14) {
      atrSeed += trueRange;
      if (index === 13) atr = atrSeed / 14;
    } else {
      atr = (atr * 13 + trueRange) / 14;
    }
    const rsi =
      averageGain === null || averageLoss === null
        ? 50
        : averageLoss === 0
        ? averageGain === 0
          ? 50
          : 100
        : 100 - 100 / (1 + averageGain / averageLoss);
    const macd = macdLine[index] - signalLine[index];
    const sma20 = sma(index, 20);
    const sma50 = sma(index, 50);
    const indicators = {
      rsi_14: rsi,
      macd: macd / bar.close,
      atr_14: atr,
      sma_20: sma20,
      sma_50: sma50,
    };
    indicatorRows.push(indicators);
    enriched.push({
      date: bar.date.length === 10 ? bar.date : bar.time,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume,
      sma_20: sma20,
      sma_50: sma50,
    });
  });

  return { candles: enriched, indicatorRows };
}

function calculateAdx(bars: Bar[], period = 14): {
  adx: number | null;
  plusDi: number | null;
  minusDi: number | null;
} {
  if (bars.length < period * 2) return { adx: null, plusDi: null, minusDi: null };
  const trueRanges: number[] = [];
  const plusMoves: number[] = [];
  const minusMoves: number[] = [];
  for (let index = 0; index < bars.length; index++) {
    const current = bars[index];
    const previous = bars[index - 1];
    trueRanges.push(
      previous
        ? Math.max(
            current.high - current.low,
            Math.abs(current.high - previous.close),
            Math.abs(current.low - previous.close)
          )
        : current.high - current.low
    );
    if (!previous) {
      plusMoves.push(0);
      minusMoves.push(0);
      continue;
    }
    const upMove = current.high - previous.high;
    const downMove = previous.low - current.low;
    plusMoves.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusMoves.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }

  let smoothedTr = trueRanges.slice(1, period + 1).reduce((sum, value) => sum + value, 0);
  let smoothedPlus = plusMoves.slice(1, period + 1).reduce((sum, value) => sum + value, 0);
  let smoothedMinus = minusMoves.slice(1, period + 1).reduce((sum, value) => sum + value, 0);
  const dxValues: number[] = new Array(bars.length).fill(Number.NaN);
  let plusDi = 0;
  let minusDi = 0;
  for (let index = period; index < bars.length; index++) {
    if (index > period) {
      smoothedTr = smoothedTr - smoothedTr / period + trueRanges[index];
      smoothedPlus = smoothedPlus - smoothedPlus / period + plusMoves[index];
      smoothedMinus = smoothedMinus - smoothedMinus / period + minusMoves[index];
    }
    plusDi = smoothedTr > 0 ? (100 * smoothedPlus) / smoothedTr : 0;
    minusDi = smoothedTr > 0 ? (100 * smoothedMinus) / smoothedTr : 0;
    const diTotal = plusDi + minusDi;
    dxValues[index] = diTotal > 0 ? (100 * Math.abs(plusDi - minusDi)) / diTotal : 0;
  }

  let adx = dxValues.slice(period, period * 2).reduce((sum, value) => sum + value, 0) / period;
  for (let index = period * 2; index < bars.length; index++) {
    adx = (adx * (period - 1) + dxValues[index]) / period;
  }
  return { adx, plusDi, minusDi };
}

function calculateTechnicalSummary(
  bars: Bar[],
  indicatorRows: TechnicalIndicators[]
): TechnicalSummary {
  const closes = bars.map((bar) => bar.close);
  const highs = bars.map((bar) => bar.high);
  const lows = bars.map((bar) => bar.low);
  const latest = bars.length - 1;
  const close = closes[latest];
  const movingAverages: ConsensusIndicator[] = [];

  for (const period of [10, 20, 50, 100]) {
    const sma =
      latest + 1 >= period
        ? closes.slice(latest - period + 1, latest + 1).reduce((sum, value) => sum + value, 0) / period
        : null;
    const emaValues = ema(closes, period);
    for (const [name, value] of [
      [`SMA ${period}`, sma],
      [`EMA ${period}`, latest + 1 >= period ? emaValues[latest] : null],
    ] as Array<[string, number | null]>) {
      movingAverages.push({
        name,
        value,
        signal:
          value === null
            ? "N/A"
            : close > value
            ? "BUY"
            : close < value
            ? "SELL"
            : "NEUTRAL",
      });
    }
  }
  const sma200 =
    latest + 1 >= 200
      ? closes.slice(latest - 199, latest + 1).reduce((sum, value) => sum + value, 0) / 200
      : null;
  movingAverages.push({
    name: "SMA 200",
    value: sma200,
    signal:
      sma200 === null
        ? "N/A"
        : close > sma200
        ? "BUY"
        : close < sma200
        ? "SELL"
        : "NEUTRAL",
  });

  const rsi = indicatorRows[latest]?.rsi_14 ?? null;
  const rsiSignal: ConsensusSignal =
    rsi === null ? "N/A" : rsi <= 30 ? "BUY" : rsi >= 70 ? "SELL" : "NEUTRAL";
  const ema12 = ema(closes, 12);
  const ema26 = ema(closes, 26);
  const macdValues = closes.map((_, index) => ema12[index] - ema26[index]);
  const macdLine = macdValues[latest];
  const macdSignalLine = ema(macdValues, 9)[latest];
  const macdHistogram = macdLine - macdSignalLine;
  const macdSignal: ConsensusSignal =
    macdHistogram > 0 ? "BUY" : macdHistogram < 0 ? "SELL" : "NEUTRAL";

  const stochasticStart = Math.max(0, bars.length - 14);
  const stochasticHigh = Math.max(...highs.slice(stochasticStart));
  const stochasticLow = Math.min(...lows.slice(stochasticStart));
  const stochasticK =
    stochasticHigh === stochasticLow
      ? null
      : (100 * (close - stochasticLow)) / (stochasticHigh - stochasticLow);
  const stochasticSignal: ConsensusSignal =
    stochasticK === null ? "N/A" : stochasticK <= 20 ? "BUY" : stochasticK >= 80 ? "SELL" : "NEUTRAL";

  const typicalPrices = bars.map((bar) => (bar.high + bar.low + bar.close) / 3);
  const cciWindow = typicalPrices.slice(-20);
  const typicalAverage =
    cciWindow.length === 20
      ? cciWindow.reduce((sum, value) => sum + value, 0) / 20
      : null;
  const meanDeviation =
    typicalAverage === null
      ? null
      : cciWindow.reduce((sum, value) => sum + Math.abs(value - typicalAverage), 0) / 20;
  const cci =
    typicalAverage === null || meanDeviation === null || meanDeviation === 0
      ? null
      : (typicalPrices[latest] - typicalAverage) / (0.015 * meanDeviation);
  const cciSignal: ConsensusSignal =
    cci === null ? "N/A" : cci <= -100 ? "BUY" : cci >= 100 ? "SELL" : "NEUTRAL";

  const adxValues = calculateAdx(bars);
  const adxSignal: ConsensusSignal =
    adxValues.adx === null
      ? "N/A"
      : adxValues.adx < 25
      ? "NEUTRAL"
      : adxValues.plusDi! > adxValues.minusDi!
      ? "BUY"
      : adxValues.minusDi! > adxValues.plusDi!
      ? "SELL"
      : "NEUTRAL";

  const highestHigh = Math.max(...highs.slice(stochasticStart));
  const lowestLow = Math.min(...lows.slice(stochasticStart));
  const williamsR =
    highestHigh === lowestLow
      ? null
      : (-100 * (highestHigh - close)) / (highestHigh - lowestLow);
  const williamsSignal: ConsensusSignal =
    williamsR === null ? "N/A" : williamsR <= -80 ? "BUY" : williamsR >= -20 ? "SELL" : "NEUTRAL";

  const oscillators: ConsensusIndicator[] = [
    { name: "RSI 14", value: rsi, signal: rsiSignal },
    { name: "MACD (12,26)", value: macdLine, signal: macdSignal },
    { name: "Stochastic %K", value: stochasticK, signal: stochasticSignal },
    { name: "CCI 20", value: cci, signal: cciSignal },
    { name: "ADX 14", value: adxValues.adx, signal: adxSignal },
    { name: "Williams %R", value: williamsR, signal: williamsSignal },
  ];
  const allIndicators = [...movingAverages, ...oscillators];
  const buy = allIndicators.filter((indicator) => indicator.signal === "BUY").length;
  const sell = allIndicators.filter((indicator) => indicator.signal === "SELL").length;
  const neutral = allIndicators.filter((indicator) => indicator.signal === "NEUTRAL").length;
  const total = buy + sell + neutral;
  const balance = total > 0 ? (buy - sell) / total : 0;
  const rating: TechnicalSummary["rating"] =
    balance >= 0.6
      ? "STRONG BUY"
      : balance >= 0.2
      ? "BUY"
      : balance <= -0.6
      ? "STRONG SELL"
      : balance <= -0.2
      ? "SELL"
      : "NEUTRAL";

  return {
    rating,
    counts: { buy, neutral, sell },
    moving_averages: movingAverages,
    oscillators,
  };
}

function signalFromScore(score: number): "BUY" | "SELL" | "HOLD" {
  return score >= 0.18 ? "BUY" : score <= -0.18 ? "SELL" : "HOLD";
}

function momentumScore(
  bar: CandlePoint,
  indicators: TechnicalIndicators
): number {
  const rsiComponent = Math.max(-1, Math.min(1, (indicators.rsi_14 - 50) / 25));
  const macdComponent = Math.tanh(indicators.macd * 100);
  const trendComponent =
    bar.sma_20 === null || bar.sma_50 === null
      ? 0
      : (bar.close > bar.sma_20 ? 0.5 : -0.5) +
        (bar.sma_20 > bar.sma_50 ? 0.5 : -0.5);
  return Math.max(-1, Math.min(1, rsiComponent * 0.35 + macdComponent * 0.35 + trendComponent * 0.3));
}

export async function getAssetMarketContext(
  symbol: AssetSymbol,
  timeframe: ChartTimeframe,
  forceRefresh = false
): Promise<AssetMarketContext> {
  const key = `${symbol}:${timeframe}`;
  const now = Date.now();
  const cached = cache.get(key);
  if (!forceRefresh && cached && now - cached.timestamp < CACHE_TTL_MS) {
    return { ...cached.context, cache_hit: true };
  }

  const interval =
    timeframe === "1H"
      ? "1h"
      : timeframe === "4H"
      ? "4h"
      : timeframe === "1Y"
      ? "1week"
      : "1day";
  const displayCount =
    timeframe === "1H"
      ? 120
      : timeframe === "4H"
      ? 180
      : timeframe === "1W"
      ? 7
      : timeframe === "1D"
      ? 120
      : 52;
  const outputsize = 260;
  const apiKey = (process.env.TWELVE_DATA_API_KEY || "").trim();
  let bars: Bar[] = [];
  let quotePrice: number | null = null;
  let quoteChange: number | null = null;
  let quoteChangePct: number | null = null;
  let source = "Twelve Data";
  let twelveDataError: unknown = null;

  try {
    const result = await fetchTwelveData(symbol, interval, outputsize, apiKey);
    bars = result.bars;
    quotePrice = result.price;
    quoteChange = result.change;
    quoteChangePct = result.change_pct;
  } catch (error) {
    twelveDataError = error;
  }

  if (bars.length < 200) {
    try {
      const result = await fetchYahoo(symbol, timeframe);
      bars = result.bars;
      quotePrice = quotePrice ?? result.price;
      source = "Yahoo Finance";
    } catch (yahooError) {
      if (twelveDataError instanceof Error && apiKey) {
        throw new Error(`${twelveDataError.message} Yahoo fallback failed: ${
          yahooError instanceof Error ? yahooError.message : "unknown error"
        }`);
      }
      throw yahooError;
    }
  }
  bars = bars.slice(-outputsize);
  if (bars.length < 2) throw new Error(`Insufficient ${timeframe} candles for ${symbol}.`);

  const { candles, indicatorRows } = calculateIndicators(bars);
  const latestIndex = candles.length - 1;
  const latestIndicators = indicatorRows[latestIndex];
  const price = quotePrice ?? bars[latestIndex].close;
  const previousClose = bars[latestIndex - 1].close;
  const change = quoteChange ?? price - previousClose;
  const changePct = quoteChangePct ?? (previousClose ? (change / previousClose) * 100 : 0);
  const scores = candles.map((candle, index) => momentumScore(candle, indicatorRows[index]));
  const currentScore = scores[latestIndex];
  const currentSignal = signalFromScore(currentScore);
  const signalMarkers: SignalMarker[] = [];
  let previousSignal = "HOLD";
  for (let index = Math.max(0, candles.length - displayCount); index < candles.length; index++) {
    const signal = signalFromScore(scores[index]);
    if (signal !== "HOLD" && signal !== previousSignal) {
      signalMarkers.push({
        date: candles[index].date,
        signal,
        price: candles[index].close,
        prob_bullish: (scores[index] + 1) / 2,
      });
    }
    previousSignal = signal;
  }

  const result: AssetMarketContext = {
    updated_at: new Date().toISOString(),
    cache_hit: false,
    quote: {
      symbol,
      price: Math.round(price * 100) / 100,
      change: Math.round(change * 100) / 100,
      change_pct: Math.round(changePct * 100) / 100,
      source,
    },
    candles: candles.slice(-displayCount),
    signal_markers: signalMarkers,
    indicators: {
      rsi_14: Math.round(latestIndicators.rsi_14 * 100) / 100,
      macd: Math.round(latestIndicators.macd * 10000) / 10000,
      atr_14: Math.round(latestIndicators.atr_14 * 100) / 100,
      sma_20: latestIndicators.sma_20 === null ? null : Math.round(latestIndicators.sma_20 * 100) / 100,
      sma_50: latestIndicators.sma_50 === null ? null : Math.round(latestIndicators.sma_50 * 100) / 100,
    },
    technical_summary: calculateTechnicalSummary(bars, indicatorRows),
    momentum_score: Math.round(currentScore * 1000) / 1000,
    signal: currentSignal,
  };
  cache.set(key, { timestamp: now, context: result });
  return result;
}
