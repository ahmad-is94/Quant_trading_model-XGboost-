"""Live market data fetcher (Twelve Data with yfinance fallback) and 15-min TTL cache."""

from __future__ import annotations

import os
import time
from datetime import datetime, timezone
from typing import Any

import pandas as pd
import requests
import yfinance as yf

from ml.data_loader import fetch_aligned_gold_macro
from ml.features import FEATURE_COLS, compute_features

TROY_OZ_TO_GRAMS = 31.1035
TOLA_TO_GRAMS = 11.6638
CACHE_TTL_SECONDS = 900  # 15 minutes

_market_cache: dict[str, Any] = {"timestamp": 0.0, "data": None}


def _fetch_twelvedata_price(symbol: str, api_key: str) -> float | None:
    """Fetch spot price from Twelve Data API."""
    if not api_key:
        return None
    try:
        resp = requests.get(
            "https://api.twelvedata.com/price",
            params={"symbol": symbol, "apikey": api_key},
            timeout=8,
        )
        if resp.status_code == 200:
            payload = resp.json()
            if "price" in payload:
                return float(payload["price"])
    except Exception:
        pass
    return None


def _fetch_yfinance_spot(ticker: str) -> float | None:
    """Fallback spot price from yfinance fast_info or recent 5d close."""
    try:
        t = yf.Ticker(ticker)
        fast = getattr(t, "fast_info", None)
        if fast and getattr(fast, "last_price", None):
            return float(fast.last_price)
        hist = t.history(period="5d", interval="1d")
        if hist is not None and not hist.empty:
            return float(hist["Close"].iloc[-1])
    except Exception:
        pass
    return None


def get_live_market_context(force_refresh: bool = False) -> dict[str, Any]:
    """Return live XAU/USD, USD/PKR conversions, DXY, US10Y, 90d chart & live features."""
    now = time.time()
    if (
        not force_refresh
        and _market_cache["data"] is not None
        and (now - _market_cache["timestamp"]) < CACHE_TTL_SECONDS
    ):
        cached = dict(_market_cache["data"])
        cached["cache_hit"] = True
        return cached

    td_key = os.getenv("TWELVE_DATA_API_KEY", "").strip()

    # 1. Fetch 6mo daily aligned candles (ensures 50d SMA + 20d corr warm-up for last 90 days)
    raw_df = fetch_aligned_gold_macro(period="6mo")
    feat_df = compute_features(raw_df)
    valid_feat = feat_df.dropna(subset=FEATURE_COLS + ["atr_14"]).copy()

    if valid_feat.empty:
        raise RuntimeError("Insufficient historical candles to compute live features.")

    latest_row = valid_feat.iloc[-1]

    # 2. Live spot XAU/USD
    xau_source = "twelvedata"
    xau_usd = _fetch_twelvedata_price("XAU/USD", td_key)
    if xau_usd is None:
        xau_source = "yfinance (GC=F)"
        xau_usd = _fetch_yfinance_spot("GC=F") or float(latest_row["Close"])

    # 3. Live spot USD/PKR
    pkr_source = "twelvedata"
    usd_pkr = _fetch_twelvedata_price("USD/PKR", td_key)
    if usd_pkr is None:
        pkr_source = "yfinance (PKR=X)"
        usd_pkr = _fetch_yfinance_spot("PKR=X") or 278.50

    # Exact PKR conversions
    pkr_per_oz = xau_usd * usd_pkr
    pkr_per_gram = pkr_per_oz / TROY_OZ_TO_GRAMS
    pkr_per_10g = pkr_per_gram * 10.0
    pkr_per_tola = pkr_per_gram * TOLA_TO_GRAMS

    # Previous close for daily change calculation
    prev_close = float(valid_feat["Close"].iloc[-2]) if len(valid_feat) > 1 else xau_usd
    change_usd = xau_usd - prev_close
    change_pct = (change_usd / prev_close) * 100.0 if prev_close > 0 else 0.0

    # 4. Last 90 daily candles for PriceChart
    chart_slice = feat_df.iloc[-90:]
    candles = []
    for idx, row in chart_slice.iterrows():
        candles.append(
            {
                "date": idx.strftime("%Y-%m-%d"),
                "open": round(float(row["Open"]), 2),
                "high": round(float(row["High"]), 2),
                "low": round(float(row["Low"]), 2),
                "close": round(float(row["Close"]), 2),
                "volume": float(row["Volume"]) if pd.notna(row["Volume"]) else 0.0,
                "sma_20": round(float(row["sma_20"]), 2) if pd.notna(row["sma_20"]) else None,
                "sma_50": round(float(row["sma_50"]), 2) if pd.notna(row["sma_50"]) else None,
            }
        )

    latest_features = {col: float(latest_row[col]) for col in FEATURE_COLS}

    result = {
        "cache_hit": False,
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "prices": {
            "xau_usd": round(xau_usd, 2),
            "change_usd": round(change_usd, 2),
            "change_pct": round(change_pct, 2),
            "usd_pkr": round(usd_pkr, 2),
            "pkr_per_oz": round(pkr_per_oz, 0),
            "pkr_per_tola": round(pkr_per_tola, 0),
            "pkr_per_10g": round(pkr_per_10g, 0),
            "dxy": round(float(latest_row["DXY_Close"]), 2),
            "us10y": round(float(latest_row["US10Y_Close"]), 3),
            "xau_source": xau_source,
            "pkr_source": pkr_source,
        },
        "atr_14": round(float(latest_row["atr_14"]), 2),
        "rsi_14": round(float(latest_row["rsi_14"]), 2),
        "latest_features": latest_features,
        "candles": candles,
        "_feat_df_tail": valid_feat.iloc[-30:],  # internal for chart signal markers
    }

    _market_cache["timestamp"] = now
    _market_cache["data"] = result
    return dict(result)
