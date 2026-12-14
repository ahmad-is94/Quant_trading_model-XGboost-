---
title: XAU Quant Analyst API
emoji: 🪙
colorFrom: yellow
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# XAU/USD Quantitative & Agentic AI Analyst — Backend API

FastAPI service (walk-forward XGBoost, FinBERT sentiment, Groq briefing).

Endpoints: `GET /health`, `GET /api/analyze`, `GET /api/backtest`.

Configure these as **Space secrets** (Settings → Variables and secrets):
`GROQ_API_KEY`, `HF_TOKEN`, `FINNHUB_API_KEY`, `TWELVE_DATA_API_KEY` (optional: `GROQ_MODEL`).
