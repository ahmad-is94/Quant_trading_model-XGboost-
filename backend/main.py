"""FastAPI server for XAU/USD Quantitative & Agentic AI Analyst."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from xgboost import XGBClassifier

from ml.features import FEATURE_COLS
from services.analyst_agent import compute_atr_trade_plan, generate_analyst_briefing
from services.market_data import get_live_market_context
from services.sentiment import get_live_sentiment

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(dotenv_path=BASE_DIR / ".env", override=False)

MODELS_DIR = BASE_DIR / "models"
MODEL_PATH = MODELS_DIR / "xgb_xau.json"
SCALER_PATH = MODELS_DIR / "scaler.joblib"
META_PATH = MODELS_DIR / "model_meta.json"
BACKTEST_PATH = MODELS_DIR / "backtest_metrics.json"

LONG_THRESHOLD = 0.62
SHORT_THRESHOLD = 0.38

app = FastAPI(
    title="XAU/USD Quantitative & Agentic AI Analyst API",
    version="1.0.0",
    description="Walk-forward XGBoost, FinBERT Sentiment, and Groq LLM Analyst for Gold (XAU/USD).",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _load_artifacts() -> tuple[XGBClassifier | None, Any | None, dict[str, Any]]:
    model: XGBClassifier | None = None
    scaler: Any | None = None
    meta: dict[str, Any] = {}

    if MODEL_PATH.exists():
        model = XGBClassifier()
        model.load_model(str(MODEL_PATH))
    if SCALER_PATH.exists():
        scaler = joblib.load(SCALER_PATH)
    if META_PATH.exists():
        meta = json.loads(META_PATH.read_text(encoding="utf-8"))

    return model, scaler, meta


_model, _scaler, _model_meta = _load_artifacts()


def _classify_signal(prob_bullish: float) -> str:
    if prob_bullish >= LONG_THRESHOLD:
        return "BUY"
    if prob_bullish <= SHORT_THRESHOLD:
        return "SELL"
    return "HOLD"


@app.get("/health")
def health_check() -> dict[str, Any]:
    """Return model load status and configured API key flags."""
    global _model, _scaler, _model_meta
    if _model is None or _scaler is None:
        _model, _scaler, _model_meta = _load_artifacts()

    return {
        "status": "ok",
        "model_loaded": _model is not None and _scaler is not None,
        "backtest_loaded": BACKTEST_PATH.exists(),
        "api_keys": {
            "groq": bool(os.getenv("GROQ_API_KEY", "").strip()),
            "huggingface": bool(os.getenv("HF_TOKEN", "").strip()),
            "finnhub": bool(os.getenv("FINNHUB_API_KEY", "").strip()),
            "twelvedata": bool(os.getenv("TWELVE_DATA_API_KEY", "").strip()),
        },
        "trained_at_utc": _model_meta.get("trained_at_utc"),
    }


@app.get("/api/backtest")
def get_backtest() -> dict[str, Any]:
    """Return saved walk-forward backtest metrics and monthly equity curve."""
    if not BACKTEST_PATH.exists():
        raise HTTPException(
            status_code=404,
            detail="backtest_metrics.json not found. Run `python -m ml.backtest` first.",
        )
    return json.loads(BACKTEST_PATH.read_text(encoding="utf-8"))


@app.get("/api/analyze")
def analyze(refresh: bool = Query(default=False, description="Bypass 15-min TTL cache")) -> dict[str, Any]:
    """Run live XAU/USD quantitative, sentiment, and agentic AI analysis."""
    global _model, _scaler, _model_meta
    if _model is None or _scaler is None:
        _model, _scaler, _model_meta = _load_artifacts()
    if _model is None or _scaler is None:
        raise HTTPException(
            status_code=503,
            detail="XGBoost model artifacts not loaded. Run `python -m ml.train` first.",
        )

    market = get_live_market_context(force_refresh=refresh)
    sentiment = get_live_sentiment(force_refresh=refresh)

    # XGBoost inference on latest stationary feature vector
    latest_vec = np.array([[market["latest_features"][col] for col in FEATURE_COLS]], dtype=float)
    X_scaled = _scaler.transform(latest_vec)
    prob_bullish = float(_model.predict_proba(X_scaled)[0, 1])
    signal = _classify_signal(prob_bullish)
    confidence_pct = round(max(prob_bullish, 1.0 - prob_bullish) * 100.0, 1)

    # Top 3 feature drivers
    feat_importances = _model_meta.get("feature_importances", [])
    top_drivers = [
        {
            "feature": item["feature"],
            "importance": round(float(item["importance"]) * 100.0, 1),
            "value": round(float(market["latest_features"].get(item["feature"], 0.0)), 4),
        }
        for item in feat_importances[:3]
    ]

    xgb_signal = {
        "signal": signal,
        "prob_bullish": round(prob_bullish, 4),
        "confidence_pct": confidence_pct,
        "long_threshold": LONG_THRESHOLD,
        "short_threshold": SHORT_THRESHOLD,
        "top_drivers": top_drivers,
    }

    # Signal markers for recent candles
    tail_df = market.pop("_feat_df_tail", None)
    signal_markers: list[dict[str, Any]] = []
    if tail_df is not None and not tail_df.empty:
        X_tail = _scaler.transform(tail_df[FEATURE_COLS].values)
        tail_probs = _model.predict_proba(X_tail)[:, 1]
        for (idx, row), p in zip(tail_df.iterrows(), tail_probs):
            sig = _classify_signal(float(p))
            if sig in ("BUY", "SELL"):
                signal_markers.append(
                    {
                        "date": idx.strftime("%Y-%m-%d"),
                        "signal": sig,
                        "price": round(float(row["Close"]), 2),
                        "prob_bullish": round(float(p), 3),
                    }
                )

    trade_plan = compute_atr_trade_plan(
        signal=signal,
        live_price=market["prices"]["xau_usd"],
        atr_14=market["atr_14"],
    )

    briefing_ctx = {
        "prices": market["prices"],
        "rsi_14": market["rsi_14"],
        "xgb_signal": xgb_signal,
        "sentiment": sentiment,
        "trade_plan": trade_plan,
    }
    briefing = generate_analyst_briefing(briefing_ctx)

    return {
        "updated_at": market["updated_at"],
        "cache_hit": market["cache_hit"],
        "prices": market["prices"],
        "atr_14": market["atr_14"],
        "rsi_14": market["rsi_14"],
        "chart_data": {
            "candles": market["candles"],
            "signal_markers": signal_markers,
        },
        "xgb_signal": xgb_signal,
        "sentiment": sentiment,
        "trade_plan": trade_plan,
        "briefing": briefing,
    }
