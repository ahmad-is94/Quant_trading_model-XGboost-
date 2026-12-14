"""Finnhub + Yahoo RSS news ingestion and Hugging Face FinBERT time-decayed sentiment scorer."""

from __future__ import annotations

import math
import os
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any

import requests
from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer

CACHE_TTL_SECONDS = 900  # 15 minutes
DECAY_TAU_HOURS = 18.0
KEYWORDS = (
    "gold",
    "xau",
    "bullion",
    "fed",
    "federal reserve",
    "fomc",
    "powell",
    "inflation",
    "cpi",
    "pce",
    "dollar",
    "usd",
    "dxy",
    "treasury",
    "yield",
    "rate",
    "rates",
)

_sentiment_cache: dict[str, Any] = {"timestamp": 0.0, "data": None}
_vader = SentimentIntensityAnalyzer()


def _matches_macro_keywords(text: str) -> bool:
    low = text.lower()
    return any(kw in low for kw in KEYWORDS)


def _fetch_finnhub_news(api_key: str, limit: int = 12) -> list[dict[str, Any]]:
    """Fetch general/forex/macro headlines from Finnhub filtered for Gold & USD macro."""
    if not api_key:
        return []
    try:
        resp = requests.get(
            "https://finnhub.io/api/v1/news",
            params={"category": "general", "token": api_key},
            timeout=10,
        )
        if resp.status_code != 200:
            return []
        items = resp.json()
        filtered = []
        for item in items:
            headline = (item.get("headline") or "").strip()
            summary = (item.get("summary") or "").strip()
            if not headline:
                continue
            if _matches_macro_keywords(f"{headline} {summary}"):
                ts = item.get("datetime") or time.time()
                pub_dt = datetime.fromtimestamp(float(ts), tz=timezone.utc)
                filtered.append(
                    {
                        "title": headline,
                        "source": item.get("source") or "Finnhub",
                        "url": item.get("url") or "",
                        "published_at": pub_dt,
                    }
                )
            if len(filtered) >= limit:
                break
        return filtered
    except Exception:
        return []


def _fetch_yahoo_rss_news(limit: int = 12) -> list[dict[str, Any]]:
    """Fallback: fetch Gold & DXY headlines from Yahoo Finance RSS."""
    url = "https://feeds.finance.yahoo.com/rss/2.0/headline?s=GC=F,DX-Y.NYB&region=US&lang=en-US"
    try:
        resp = requests.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=10)
        if resp.status_code != 200:
            return []
        root = ET.fromstring(resp.text)
        items = []
        for elem in root.findall(".//item")[:limit]:
            title = (elem.findtext("title") or "").strip()
            link = (elem.findtext("link") or "").strip()
            pub_raw = elem.findtext("pubDate") or ""
            try:
                pub_dt = parsedate_to_datetime(pub_raw).astimezone(timezone.utc)
            except Exception:
                pub_dt = datetime.now(timezone.utc)
            if title:
                items.append(
                    {
                        "title": title,
                        "source": "Yahoo Finance RSS",
                        "url": link,
                        "published_at": pub_dt,
                    }
                )
        return items
    except Exception:
        return []


def _score_via_hf(headline: str, hf_token: str, model_id: str) -> tuple[float | None, bool]:
    """Score a single headline via Hugging Face Inference API: S = P(pos) - P(neg).

    Returns (score_or_none, should_abort_hf_batch).
    """
    if not hf_token:
        return None, True
    headers = {"Authorization": f"Bearer {hf_token}"}
    endpoint = f"https://router.huggingface.co/hf-inference/models/{model_id}"
    try:
        resp = requests.post(
            endpoint,
            headers=headers,
            json={"inputs": headline, "options": {"wait_for_model": True}},
            timeout=10,
        )
        if resp.status_code in (401, 402, 403):
            return None, True
        if resp.status_code == 200:
            data = resp.json()
            # Response can be [[{label, score}, ...]] or [{label, score}, ...]
            scores_list = (
                data[0]
                if (isinstance(data, list) and data and isinstance(data[0], list))
                else data
            )
            if isinstance(scores_list, list):
                p_pos = 0.0
                p_neg = 0.0
                for entry in scores_list:
                    lbl = str(entry.get("label", "")).lower()
                    val = float(entry.get("score", 0.0))
                    if "pos" in lbl:
                        p_pos = val
                    elif "neg" in lbl:
                        p_neg = val
                return max(-1.0, min(1.0, p_pos - p_neg)), False
    except Exception:
        pass
    return None, False


def _score_headline(headline: str, hf_token: str, hf_available: bool) -> tuple[float, str, bool]:
    """Score headline using FinBERT -> DistilRoBERTa -> VADER fallback."""
    if hf_token and hf_available:
        score, abort = _score_via_hf(headline, hf_token, "ProsusAI/finbert")
        if score is not None:
            return score, "ProsusAI/finbert", True
        if abort:
            vader_score = float(_vader.polarity_scores(headline)["compound"])
            return vader_score, "VADER Lexicon", False
        score, abort = _score_via_hf(
            headline, hf_token, "mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis"
        )
        if score is not None:
            return score, "distilroberta-financial", True
        if abort:
            vader_score = float(_vader.polarity_scores(headline)["compound"])
            return vader_score, "VADER Lexicon", False

    vader_score = float(_vader.polarity_scores(headline)["compound"])
    return vader_score, "VADER Lexicon", hf_available


def _sentiment_label(score: float) -> str:
    if score >= 0.15:
        return "Bullish"
    if score <= -0.15:
        return "Bearish"
    return "Neutral"


def get_live_sentiment(force_refresh: bool = False) -> dict[str, Any]:
    """Fetch up to 12 headlines, score them, and compute 18-hour time-decayed aggregate."""
    now_ts = time.time()
    if (
        not force_refresh
        and _sentiment_cache["data"] is not None
        and (now_ts - _sentiment_cache["timestamp"]) < CACHE_TTL_SECONDS
    ):
        return dict(_sentiment_cache["data"])

    finnhub_key = os.getenv("FINNHUB_API_KEY", "").strip()
    hf_token = os.getenv("HF_TOKEN", "").strip()

    news_source = "Finnhub"
    articles = _fetch_finnhub_news(finnhub_key, limit=12)
    if not articles:
        news_source = "Yahoo Finance RSS"
        articles = _fetch_yahoo_rss_news(limit=12)

    now_dt = datetime.now(timezone.utc)
    scored_items = []
    weighted_sum = 0.0
    weight_total = 0.0
    scorer_used = "VADER Lexicon"
    hf_available = bool(hf_token)

    for art in articles:
        pub_dt: datetime = art["published_at"]
        hours_ago = max(0.0, (now_dt - pub_dt).total_seconds() / 3600.0)
        weight = math.exp(-hours_ago / DECAY_TAU_HOURS)
        score, scorer_used, hf_available = _score_headline(art["title"], hf_token, hf_available)

        weighted_sum += weight * score
        weight_total += weight

        scored_items.append(
            {
                "title": art["title"],
                "source": art["source"],
                "url": art["url"],
                "published_at": pub_dt.isoformat(),
                "hours_ago": round(hours_ago, 1),
                "score": round(score, 3),
                "label": _sentiment_label(score),
                "weight": round(weight, 3),
            }
        )

    aggregate_score = (weighted_sum / weight_total) if weight_total > 0 else 0.0
    result = {
        "aggregate_score": round(aggregate_score, 3),
        "label": _sentiment_label(aggregate_score),
        "news_source": news_source,
        "scorer": scorer_used,
        "headline_count": len(scored_items),
        "headlines": scored_items,
        "updated_at": now_dt.isoformat(),
    }

    _sentiment_cache["timestamp"] = now_ts
    _sentiment_cache["data"] = result
    return dict(result)
