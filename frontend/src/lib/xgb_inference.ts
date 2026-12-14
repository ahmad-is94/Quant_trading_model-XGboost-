import xgbModelRaw from "@/data/xgb_xau.json";
import scalerRaw from "@/data/scaler.json";
import modelMetaRaw from "@/data/model_meta.json";

export const LONG_THRESHOLD = 0.62;
export const SHORT_THRESHOLD = 0.38;

export const FEATURE_COLS = [
  "dist_sma_20",
  "dist_sma_50",
  "rsi_14",
  "macd_hist_norm",
  "atr_pct_14",
  "bb_pos_20",
  "dxy_ret_1d",
  "dxy_ret_5d",
  "dxy_ret_20d",
  "us10y_diff_1d",
  "us10y_diff_5d",
  "us10y_diff_20d",
  "corr_gold_dxy_20",
  "corr_gold_10y_20",
] as const;

export type FeatureName = (typeof FEATURE_COLS)[number];

export interface RawMarketRow {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  dxyClose: number;
  us10yClose: number;
}

export interface ComputedFeatureRow extends RawMarketRow {
  sma_20: number | null;
  sma_50: number | null;
  atr_14: number | null;
  features: Record<FeatureName, number> | null;
}

interface XGBTree {
  left_children: number[];
  right_children: number[];
  split_indices: number[];
  split_conditions: number[];
  default_left: number[];
  base_weights?: number[];
}

interface XGBModelJSON {
  learner: {
    learner_model_param: {
      base_score: string;
    };
    gradient_booster: {
      model: {
        trees: XGBTree[];
      };
    };
  };
}

interface ScalerJSON {
  features: string[];
  center: number[];
  scale: number[];
}

interface ModelMetaJSON {
  feature_importances: Array<{ feature: string; importance: number }>;
  trained_at_utc?: string;
}

const xgbModel = xgbModelRaw as unknown as XGBModelJSON;
const scaler = scalerRaw as ScalerJSON;
export const modelMeta = modelMetaRaw as ModelMetaJSON;

function parseBaseScoreLogit(raw: string): number {
  const cleaned = String(raw).replace(/[\[\]\s]/g, "");
  const p = Number.parseFloat(cleaned);
  const clamped = Math.min(1 - 1e-12, Math.max(1e-12, Number.isFinite(p) ? p : 0.5));
  return Math.log(clamped / (1 - clamped));
}

const BASE_MARGIN = parseBaseScoreLogit(xgbModel.learner.learner_model_param.base_score);
const TREES = xgbModel.learner.gradient_booster.model.trees;

/**
 * Exact pandas ewm(alpha, min_periods, adjust=False).mean()
 */
function ewmMean(values: number[], alpha: number, minPeriods: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  let state: number | null = null;
  let validCount = 0;

  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) {
      out[i] = validCount >= minPeriods ? state : null;
      continue;
    }
    validCount++;
    if (state === null) {
      state = v;
    } else {
      state = alpha * v + (1 - alpha) * state;
    }
    out[i] = validCount >= minPeriods ? state : null;
  }
  return out;
}

function rollingMean(values: number[], window: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  for (let i = window - 1; i < values.length; i++) {
    let sum = 0;
    let ok = true;
    for (let j = i - window + 1; j <= i; j++) {
      if (!Number.isFinite(values[j])) {
        ok = false;
        break;
      }
      sum += values[j];
    }
    out[i] = ok ? sum / window : null;
  }
  return out;
}

function rollingStdDdof0(values: number[], window: number, means: (number | null)[]): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  for (let i = window - 1; i < values.length; i++) {
    const mean = means[i];
    if (mean === null) continue;
    let sumSq = 0;
    for (let j = i - window + 1; j <= i; j++) {
      const diff = values[j] - mean;
      sumSq += diff * diff;
    }
    out[i] = Math.sqrt(sumSq / window);
  }
  return out;
}

function rollingPearsonCorr(a: number[], b: number[], window: number): (number | null)[] {
  const out: (number | null)[] = new Array(a.length).fill(null);
  for (let i = window - 1; i < a.length; i++) {
    let sumA = 0;
    let sumB = 0;
    let ok = true;
    for (let j = i - window + 1; j <= i; j++) {
      if (!Number.isFinite(a[j]) || !Number.isFinite(b[j])) {
        ok = false;
        break;
      }
      sumA += a[j];
      sumB += b[j];
    }
    if (!ok) continue;
    const meanA = sumA / window;
    const meanB = sumB / window;
    let cov = 0;
    let varA = 0;
    let varB = 0;
    for (let j = i - window + 1; j <= i; j++) {
      const da = a[j] - meanA;
      const db = b[j] - meanB;
      cov += da * db;
      varA += da * da;
      varB += db * db;
    }
    const denom = Math.sqrt(varA * varB);
    out[i] = denom > 0 ? cov / denom : null;
  }
  return out;
}

/**
 * Exact TypeScript port of backend/ml/features.py:compute_features
 */
export function computeStationaryFeatures(rows: RawMarketRow[]): ComputedFeatureRow[] {
  const n = rows.length;
  const close = rows.map((r) => r.close);
  const high = rows.map((r) => r.high);
  const low = rows.map((r) => r.low);
  const dxy = rows.map((r) => r.dxyClose);
  const us10y = rows.map((r) => r.us10yClose);

  const sma20 = rollingMean(close, 20);
  const sma50 = rollingMean(close, 50);
  const bbStd20 = rollingStdDdof0(close, 20, sma20);

  // Wilder RSI-14 (matches pandas diff() -> gain/loss -> ewm(alpha=1/14, min_periods=14, adjust=False))
  const gains: number[] = new Array(n).fill(Number.NaN);
  const losses: number[] = new Array(n).fill(Number.NaN);
  for (let i = 1; i < n; i++) {
    const delta = close[i] - close[i - 1];
    gains[i] = delta > 0 ? delta : 0;
    losses[i] = delta < 0 ? -delta : 0;
  }
  const avgGain = ewmMean(gains, 1 / 14, 14);
  const avgLoss = ewmMean(losses, 1 / 14, 14);
  const rsi14: number[] = new Array(n).fill(50);
  for (let i = 0; i < n; i++) {
    const ag = avgGain[i];
    const al = avgLoss[i];
    if (ag === null || al === null || al === 0) {
      rsi14[i] = 50;
    } else {
      const rs = ag / al;
      const val = 100 - 100 / (1 + rs);
      rsi14[i] = Math.min(100, Math.max(0, val));
    }
  }

  // MACD Histogram normalized by Close (EMA 12, EMA 26, Signal 9 with adjust=False)
  const ema12 = ewmMean(close, 2 / (12 + 1), 1);
  const ema26 = ewmMean(close, 2 / (26 + 1), 1);
  const macdLine = close.map((_, i) => (ema12[i] ?? 0) - (ema26[i] ?? 0));
  const signal9 = ewmMean(macdLine, 2 / (9 + 1), 1);

  // Wilder ATR-14
  const tr: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      tr[i] = high[i] - low[i];
    } else {
      const prevClose = close[i - 1];
      tr[i] = Math.max(
        high[i] - low[i],
        Math.abs(high[i] - prevClose),
        Math.abs(low[i] - prevClose)
      );
    }
  }
  const atr14 = ewmMean(tr, 1 / 14, 14);

  // Cross-asset returns & yield diffs
  const goldRet1d: number[] = new Array(n).fill(Number.NaN);
  const dxyRet1d: number[] = new Array(n).fill(Number.NaN);
  const dxyRet5d: number[] = new Array(n).fill(Number.NaN);
  const dxyRet20d: number[] = new Array(n).fill(Number.NaN);
  const us10yDiff1d: number[] = new Array(n).fill(Number.NaN);
  const us10yDiff5d: number[] = new Array(n).fill(Number.NaN);
  const us10yDiff20d: number[] = new Array(n).fill(Number.NaN);

  for (let i = 0; i < n; i++) {
    if (i >= 1) {
      goldRet1d[i] = (close[i] - close[i - 1]) / close[i - 1];
      dxyRet1d[i] = (dxy[i] - dxy[i - 1]) / dxy[i - 1];
      us10yDiff1d[i] = us10y[i] - us10y[i - 1];
    }
    if (i >= 5) {
      dxyRet5d[i] = (dxy[i] - dxy[i - 5]) / dxy[i - 5];
      us10yDiff5d[i] = us10y[i] - us10y[i - 5];
    }
    if (i >= 20) {
      dxyRet20d[i] = (dxy[i] - dxy[i - 20]) / dxy[i - 20];
      us10yDiff20d[i] = us10y[i] - us10y[i - 20];
    }
  }

  const corrGoldDxy20 = rollingPearsonCorr(goldRet1d, dxyRet1d, 20);
  const corrGold10y20 = rollingPearsonCorr(goldRet1d, us10yDiff1d, 20);

  return rows.map((row, i) => {
    const s20 = sma20[i];
    const s50 = sma50[i];
    const a14 = atr14[i];
    const std20 = bbStd20[i];
    const cDxy = corrGoldDxy20[i];
    const c10y = corrGold10y20[i];

    let features: Record<FeatureName, number> | null = null;
    if (
      s20 !== null &&
      s50 !== null &&
      a14 !== null &&
      std20 !== null &&
      std20 > 0 &&
      cDxy !== null &&
      c10y !== null &&
      Number.isFinite(dxyRet20d[i]) &&
      Number.isFinite(us10yDiff20d[i])
    ) {
      const bbLower = s20 - 2 * std20;
      const bbUpper = s20 + 2 * std20;
      features = {
        dist_sma_20: (row.close - s20) / s20,
        dist_sma_50: (row.close - s50) / s50,
        rsi_14: rsi14[i],
        macd_hist_norm: (macdLine[i] - (signal9[i] ?? 0)) / row.close,
        atr_pct_14: a14 / row.close,
        bb_pos_20: (row.close - bbLower) / (bbUpper - bbLower),
        dxy_ret_1d: dxyRet1d[i],
        dxy_ret_5d: dxyRet5d[i],
        dxy_ret_20d: dxyRet20d[i],
        us10y_diff_1d: us10yDiff1d[i],
        us10y_diff_5d: us10yDiff5d[i],
        us10y_diff_20d: us10yDiff20d[i],
        corr_gold_dxy_20: cDxy,
        corr_gold_10y_20: c10y,
      };
    }

    return {
      ...row,
      sma_20: s20,
      sma_50: s50,
      atr_14: a14,
      features,
    };
  });
}

export function scaleFeatures(features: Record<FeatureName, number>): number[] {
  return FEATURE_COLS.map((name, idx) => {
    const raw = features[name];
    return (raw - scaler.center[idx]) / scaler.scale[idx];
  });
}

export function predictBullishProbability(features: Record<FeatureName, number>): number {
  const x = scaleFeatures(features);
  let margin = BASE_MARGIN;

  for (let t = 0; t < TREES.length; t++) {
    const tree = TREES[t];
    let node = 0;
    while (tree.left_children[node] !== -1) {
      const featIdx = tree.split_indices[node];
      const val = x[featIdx];
      if (!Number.isFinite(val)) {
        node = tree.default_left[node] ? tree.left_children[node] : tree.right_children[node];
      } else {
        node =
          val < tree.split_conditions[node]
            ? tree.left_children[node]
            : tree.right_children[node];
      }
    }
    // In XGBoost JSON, leaf value is stored in split_conditions[node] (and base_weights[node] holds leaf weight)
    margin += tree.split_conditions[node];
  }

  return 1 / (1 + Math.exp(-margin));
}

export function classifySignal(probBullish: number): "BUY" | "SELL" | "HOLD" {
  if (probBullish >= LONG_THRESHOLD) return "BUY";
  if (probBullish <= SHORT_THRESHOLD) return "SELL";
  return "HOLD";
}

export function getTopDrivers(features: Record<FeatureName, number>) {
  return (modelMeta.feature_importances || []).slice(0, 3).map((item) => ({
    feature: item.feature,
    importance: Math.round(item.importance * 1000) / 10,
    value: Math.round((features[item.feature as FeatureName] ?? 0) * 10000) / 10000,
  }));
}
