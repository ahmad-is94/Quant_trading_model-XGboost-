"""Stationary feature engineering shared identically across training and live inference."""

from __future__ import annotations

import numpy as np
import pandas as pd

FEATURE_COLS: list[str] = [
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
]


def _wilder_rsi(close: pd.Series, period: int = 14) -> pd.Series:
    """Compute Wilder's 14-day RSI scaled 0-100."""
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = (-delta).clip(lower=0.0)
    avg_gain = gain.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    rsi = 100.0 - (100.0 / (1.0 + rs))
    return rsi.fillna(50.0).clip(0.0, 100.0)


def _wilder_atr(high: pd.Series, low: pd.Series, close: pd.Series, period: int = 14) -> pd.Series:
    """Compute Wilder's 14-day Average True Range."""
    prev_close = close.shift(1)
    tr = pd.concat(
        [
            high - low,
            (high - prev_close).abs(),
            (low - prev_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    return tr.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()


def compute_features(df: pd.DataFrame) -> pd.DataFrame:
    """Compute stationary technical & cross-asset features from OHLCV + macro DataFrame.

    Returns a copy of df enriched with FEATURE_COLS, sma_20, sma_50, and atr_14.
    """
    out = df.copy()
    close = out["Close"].astype(float)
    high = out["High"].astype(float)
    low = out["Low"].astype(float)
    dxy = out["DXY_Close"].astype(float)
    us10y = out["US10Y_Close"].astype(float)

    # Moving averages (kept for charting, never passed raw to XGBoost)
    sma_20 = close.rolling(window=20, min_periods=20).mean()
    sma_50 = close.rolling(window=50, min_periods=50).mean()
    out["sma_20"] = sma_20
    out["sma_50"] = sma_50

    out["dist_sma_20"] = (close - sma_20) / sma_20
    out["dist_sma_50"] = (close - sma_50) / sma_50

    # Wilder RSI-14
    out["rsi_14"] = _wilder_rsi(close, period=14)

    # Normalized MACD histogram
    ema_12 = close.ewm(span=12, adjust=False).mean()
    ema_26 = close.ewm(span=26, adjust=False).mean()
    macd_line = ema_12 - ema_26
    signal_9 = macd_line.ewm(span=9, adjust=False).mean()
    out["macd_hist_norm"] = (macd_line - signal_9) / close

    # ATR-14 (raw kept separately for SL/TP, percentage passed to XGBoost)
    atr_14 = _wilder_atr(high, low, close, period=14)
    out["atr_14"] = atr_14
    out["atr_pct_14"] = atr_14 / close

    # 20-day Bollinger Band position
    bb_std_20 = close.rolling(window=20, min_periods=20).std(ddof=0)
    bb_upper = sma_20 + 2.0 * bb_std_20
    bb_lower = sma_20 - 2.0 * bb_std_20
    bb_width = (bb_upper - bb_lower).replace(0.0, np.nan)
    out["bb_pos_20"] = (close - bb_lower) / bb_width

    # Cross-asset stationary macro returns & yield diffs
    out["dxy_ret_1d"] = dxy.pct_change(1)
    out["dxy_ret_5d"] = dxy.pct_change(5)
    out["dxy_ret_20d"] = dxy.pct_change(20)

    out["us10y_diff_1d"] = us10y.diff(1)
    out["us10y_diff_5d"] = us10y.diff(5)
    out["us10y_diff_20d"] = us10y.diff(20)

    # 20-day rolling Pearson correlations on daily changes
    gold_ret_1d = close.pct_change(1)
    out["corr_gold_dxy_20"] = gold_ret_1d.rolling(20, min_periods=20).corr(out["dxy_ret_1d"])
    out["corr_gold_10y_20"] = gold_ret_1d.rolling(20, min_periods=20).corr(out["us10y_diff_1d"])

    return out


def add_training_target(df: pd.DataFrame, threshold: float = 0.0025) -> pd.DataFrame:
    """Compute next-day return and ternary-filtered binary target for training only."""
    out = df.copy()
    out["next_ret"] = (out["Close"].shift(-1) - out["Close"]) / out["Close"]
    out["target"] = np.where(
        out["next_ret"] > threshold,
        1.0,
        np.where(out["next_ret"] < -threshold, 0.0, np.nan),
    )
    return out
