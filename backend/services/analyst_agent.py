"""Groq LLM synthesis engine and ATR-based risk level calculator."""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from typing import Any

import requests


def compute_atr_trade_plan(signal: str, live_price: float, atr_14: float) -> dict[str, Any]:
    """Compute 1:2 R:R ATR-based Entry, Stop-Loss, and Take-Profit levels."""
    sl_dist = 1.5 * atr_14
    tp_dist = 3.0 * atr_14

    if signal == "SELL":
        stop_loss = live_price + sl_dist
        take_profit = live_price - tp_dist
    else:
        # BUY or HOLD (conditional long breakout reference)
        stop_loss = live_price - sl_dist
        take_profit = live_price + tp_dist

    return {
        "signal": signal,
        "entry_price": round(live_price, 2),
        "atr_14": round(atr_14, 2),
        "stop_loss": round(stop_loss, 2),
        "take_profit": round(take_profit, 2),
        "sl_distance": round(sl_dist, 2),
        "tp_distance": round(tp_dist, 2),
        "risk_reward": "1:2.0",
    }


def _fallback_briefing(context: dict[str, Any]) -> dict[str, Any]:
    """Deterministic rule-based 3-section institutional summary when Groq is unavailable."""
    prices = context["prices"]
    xgb = context["xgb_signal"]
    sent = context["sentiment"]
    plan = context["trade_plan"]

    sig = xgb["signal"]
    prob = xgb["prob_bullish"]
    top_drv = ", ".join(f"{d['feature']} ({d['value']:.4f})" for d in xgb["top_drivers"])

    macro_technical = (
        f"XAU/USD is trading at ${prices['xau_usd']:,.2f} ({prices['change_pct']:+.2f}%), "
        f"with DXY at {prices['dxy']} and US 10Y yield at {prices['us10y']}%. "
        f"The walk-forward XGBoost model outputs a {sig} stance (P(Bullish)={prob:.2%}), "
        f"driven primarily by {top_drv}."
    )
    sentiment_event_risk = (
        f"Time-decayed news sentiment ({sent['scorer']} via {sent['news_source']}) stands at "
        f"{sent['aggregate_score']:+.3f} ({sent['label']}) across {sent['headline_count']} macro headlines. "
        f"Monitor upcoming Fed rate commentary, CPI/PCE prints, and USD liquidity shifts for headline volatility."
    )
    execution_risk_plan = (
        f"Based on 14-day ATR of ${plan['atr_14']:.2f}, the {sig} framework sets Entry at "
        f"${plan['entry_price']:,.2f}, Stop-Loss at ${plan['stop_loss']:,.2f} (1.5x ATR), and "
        f"Take-Profit at ${plan['take_profit']:,.2f} (3.0x ATR) for a disciplined {plan['risk_reward']} R:R profile."
    )

    return {
        "macro_technical": macro_technical,
        "sentiment_event_risk": sentiment_event_risk,
        "execution_risk_plan": execution_risk_plan,
        "provider": "Rule-Based Fallback Engine",
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


def generate_analyst_briefing(context: dict[str, Any]) -> dict[str, Any]:
    """Generate a 3-section institutional briefing via Groq llama-3.3-70b-versatile."""
    groq_key = os.getenv("GROQ_API_KEY", "").strip()
    if not groq_key:
        return _fallback_briefing(context)

    system_prompt = (
        "You are an institutional Gold (XAU/USD) Quantitative Portfolio Manager. "
        "Given structured JSON market, XGBoost, FinBERT sentiment, and ATR risk data, "
        "return ONLY a valid JSON object with exactly three string keys: "
        '"macro_technical", "sentiment_event_risk", and "execution_risk_plan". '
        "Each section must be 2-3 crisp, data-backed institutional sentences citing exact numbers from the context. "
        "The stop-loss is exactly 1.5x ATR14 and take-profit exactly 3.0x ATR14 from entry; quote these multiples "
        "and the provided price levels verbatim. Do not invent position-sizing rules or facts not in the context."
    )

    compact_ctx = {
        "prices": context["prices"],
        "rsi_14": context.get("rsi_14"),
        "xgb_signal": context["xgb_signal"],
        "sentiment": {
            "aggregate_score": context["sentiment"]["aggregate_score"],
            "label": context["sentiment"]["label"],
            "top_headlines": [h["title"] for h in context["sentiment"]["headlines"][:5]],
        },
        "trade_plan": context["trade_plan"],
    }

    # Primary model per spec, then optional override, then currently-available Groq models
    candidates: list[str] = []
    for m in (
        "llama-3.3-70b-versatile",
        os.getenv("GROQ_MODEL", "").strip(),
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
    ):
        if m and m not in candidates:
            candidates.append(m)

    for model_id in candidates:
        try:
            resp = requests.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {groq_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": model_id,
                    "temperature": 0.2,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": json.dumps(compact_ctx)},
                    ],
                },
                timeout=30,
            )
            if resp.status_code != 200:
                continue
            content = resp.json()["choices"][0]["message"]["content"]
            parsed = json.loads(content)
            if all(
                k in parsed and isinstance(parsed[k], str)
                for k in ("macro_technical", "sentiment_event_risk", "execution_risk_plan")
            ):
                return {
                    "macro_technical": parsed["macro_technical"],
                    "sentiment_event_risk": parsed["sentiment_event_risk"],
                    "execution_risk_plan": parsed["execution_risk_plan"],
                    "provider": f"Groq {model_id}",
                    "generated_at": datetime.now(timezone.utc).isoformat(),
                }
        except Exception:
            continue

    return _fallback_briefing(context)
