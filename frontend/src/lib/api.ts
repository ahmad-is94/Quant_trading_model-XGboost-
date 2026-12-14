export interface LivePrices {
  xau_usd: number;
  change_usd: number;
  change_pct: number;
  usd_pkr: number;
  pkr_per_oz: number;
  pkr_per_tola: number;
  pkr_per_10g: number;
  dxy: number;
  us10y: number;
  xau_source: string;
  pkr_source: string;
}

export interface CandlePoint {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  sma_20: number | null;
  sma_50: number | null;
}

export interface SignalMarker {
  date: string;
  signal: "BUY" | "SELL";
  price: number;
  prob_bullish: number;
}

export interface FeatureDriver {
  feature: string;
  importance: number;
  value: number;
}

export interface XGBSignal {
  signal: "BUY" | "SELL" | "HOLD";
  prob_bullish: number;
  confidence_pct: number;
  long_threshold: number;
  short_threshold: number;
  top_drivers: FeatureDriver[];
}

export interface ScoredHeadline {
  title: string;
  source: string;
  url: string;
  published_at: string;
  hours_ago: number;
  score: number;
  label: "Bullish" | "Bearish" | "Neutral";
  weight: number;
}

export interface SentimentData {
  aggregate_score: number;
  label: "Bullish" | "Bearish" | "Neutral";
  news_source: string;
  scorer: string;
  headline_count: number;
  headlines: ScoredHeadline[];
  updated_at: string;
}

export interface TradePlan {
  signal: "BUY" | "SELL" | "HOLD";
  entry_price: number;
  atr_14: number;
  stop_loss: number;
  take_profit: number;
  sl_distance: number;
  tp_distance: number;
  risk_reward: string;
}

export interface AnalystBriefing {
  macro_technical: string;
  sentiment_event_risk: string;
  execution_risk_plan: string;
  provider: string;
  generated_at: string;
}

export interface AnalyzeResponse {
  updated_at: string;
  cache_hit: boolean;
  prices: LivePrices;
  atr_14: number;
  rsi_14: number;
  chart_data: {
    candles: CandlePoint[];
    signal_markers: SignalMarker[];
  };
  xgb_signal: XGBSignal;
  sentiment: SentimentData;
  trade_plan: TradePlan;
  briefing: AnalystBriefing;
}

export interface EquityPoint {
  date: string;
  strategy: number;
  benchmark: number;
}

export interface BacktestResponse {
  sharpe_ratio: number;
  max_drawdown_pct: number;
  win_rate_pct: number;
  profit_factor: number;
  total_trades: number;
  total_return_pct: number;
  benchmark_return_pct: number;
  oos_start_date: string;
  oos_end_date: string;
  oos_days: number;
  equity_curve: EquityPoint[];
}

export interface HealthResponse {
  status: string;
  model_loaded: boolean;
  backtest_loaded: boolean;
  api_keys: {
    groq: boolean;
    huggingface: boolean;
    finnhub: boolean;
    twelvedata: boolean;
  };
  trained_at_utc: string | null;
}

const API_BASE =
  (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/$/, "");

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${path} failed (${res.status}): ${text}`);
  }
  return res.json() as Promise<T>;
}

export function fetchAnalyze(refresh = false): Promise<AnalyzeResponse> {
  return fetchJson<AnalyzeResponse>(refresh ? "/api/analyze?refresh=true" : "/api/analyze");
}

export function fetchBacktest(): Promise<BacktestResponse> {
  return fetchJson<BacktestResponse>("/api/backtest");
}

export function fetchHealth(): Promise<HealthResponse> {
  return fetchJson<HealthResponse>("/health");
}
