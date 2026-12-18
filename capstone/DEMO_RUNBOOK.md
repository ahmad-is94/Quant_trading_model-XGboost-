# 15-Minute Capstone Demo Runbook & Defense Script

**Project:** XAU/USD Quantitative & Agentic AI Analyst (`Quant_trading_model-XGboost-`)  
**Presenter:** Ahmad Ali (`70177681`) | **Course:** AI-101L (Lab 16 Capstone)

---

## Pre-Demo Checklist (2 Minutes Before Presenting)
1. Open the live **Netlify URL** in a browser tab and click **Refresh Live Analysis** once so data is warm.
2. Open a terminal at the repo root (`e:\AI\xau-quant-analyst`) ready to run `python capstone/drift_and_feedback.py`.
3. Have `capstone/MODEL_CARD.md` and `capstone/TECHNICAL_REPORT.md` open in a second tab for quick metric reference.

---

## Part 1: Architecture & Methodology Slides (Minutes 0:00 – 5:00)

- **0:00 – 1:15 | Problem & Value Proposition:**
  - Gold (`XAU/USD`) traders—especially in PKR bullion markets—juggle spot charts, DXY/US10Y macro feeds, news headlines, and volatility risk sizing across disconnected tools.
  - This project unifies a leak-free walk-forward XGBoost model, 18-hour time-decayed macro news sentiment, deterministic 1.5×/3.0× ATR(14) risk levels, and a Groq LLM briefing into one terminal.
- **1:15 – 2:45 | Leak-Free Data & Stationary Features (Stages 2–3):**
  - 10 years of daily Gold (`GC=F`), DXY (`DX-Y.NYB`), and US10Y (`^TNX`) aligned strictly on Gold trading dates using **`ffill()` only** (never `bfill()`).
  - **Stationarity Mandate:** Raw dollar prices are never fed to XGBoost (Gold tripled over the decade). Only 14 dimensionless/bounded features (`dist_sma_20/50`, `rsi_14`, `macd_hist_norm`, `atr_pct_14`, `bb_pos_20`, DXY returns, US10Y yield diffs, and 20-day rolling correlations) scaled with fold-isolated `RobustScaler()`.
- **2:45 – 4:00 | Walk-Forward Backtest & Honest Results (Stages 4–5):**
  - Expanding window (min 504 days train, 2-day embargo gap, 63-day OOS folds) across **1,953 OOS days (`2019-03-05` → `2026-12-03`)** with `0.03%` round-trip slippage per position change.
  - At `0.62` (BUY) / `0.38` (SELL) thresholds: **Sharpe `0.27`**, **Win Rate `51.98%`**, **Profit Factor `1.13`**, **Max Drawdown `-22.13%`** over **615 trades** (vs `-0.12` Sharpe at `0.56 / 0.44`).
  - Explicitly note limitations: trails passive Gold Buy & Hold (`+195.11%`) in a secular bull market, single model family evaluated, and post-hoc threshold optimism.
- **4:00 – 5:00 | Cross-Language Parity & Serverless Serving (Stages 6–7):**
  - Exported `xgb_xau.json` (250 trees) + `scaler.json` to a zero-dependency TypeScript engine (`frontend/src/lib/xgb_inference.ts`) deployed on Netlify serverless API routes.
  - Verified against Python `XGBClassifier.predict_proba()` to **`5.11e-8`** max error (7+ decimal places).

---

## Part 2: Live Product & Stage 8 Monitoring Walkthrough (Minutes 5:00 – 10:00)

- **5:00 – 6:00 | Ticker Bar & Chart:**
  - Show live **XAU/USD** (`Twelve Data`), exact **PKR/Tola & PKR/10g** conversions (`31.1035 g/oz`, `11.6638 g/tola`), **DXY**, and **US10Y**.
  - Point out the interactive 90-day candlestick chart with SMA-20/50 and BUY/SELL overlay markers.
- **6:00 – 7:15 | XGBoost Signal Card & Backtest Scorecard:**
  - Highlight the `BUY / SELL / HOLD` badge, `P(Bullish)` gauge with **`≤38%` / `≥62%`** thresholds, and top 3 live feature drivers (`atr_pct_14`, `dxy_ret_5d`, `us10y_diff_5d`).
  - Show the Walk-Forward Backtest card (`Sharpe 0.27`, `MaxDD -22.13%`, `WinRate 51.98%`, `PF 1.13`, Strategy vs Buy & Hold equity curve).
- **7:15 – 8:30 | Sentiment Engine & Groq AI Briefing:**
  - Show the 18-hour time-decayed sentiment gauge + scored live Finnhub headlines (explain the resilient `ProsusAI/finbert` → `Groq openai/gpt-oss-120b` → offline lexicon fallback chain).
  - Show the 3-section Groq Portfolio Manager Briefing and deterministic **1.5× ATR Stop-Loss / 3.0× ATR Take-Profit (`1:2.0 R:R`)** table.
- **8:30 – 10:00 | Live Terminal Demo — Stage 8 Drift & Feedback Monitor:**
  - Run:
    ```bash
    python capstone/drift_and_feedback.py
    ```
  - Point out the SQLite tables (`model_versions`, `predictions`, `feedback`), joined live performance metrics, and the 3 verified PSI drift bands (`OK < 0.10`, `WARNING 0.10–0.25`, `CRITICAL > 0.25`).

---

## Part 3: Q&A & Prepared Defense Answers (Minutes 10:00 – 15:00)

1. **Q: Why is your Sharpe Ratio `0.27` while Gold Buy & Hold returned `+195%`?**
   - *A:* Gold experienced a historic secular bull run from 2019–2026. A symmetric daily long/short classifier stays flat or short on pullbacks, sacrificing secular trend beta in exchange for lower tail risk (`-22.13%` max drawdown) and market-neutral directional discipline. Reporting this transparently—rather than cherry-picking an in-sample curve—is core to Responsible AI in finance.
2. **Q: How did you guarantee zero look-ahead leakage?**
   - *A:* Four structural safeguards: (1) strict `ffill()` only on macro holiday gaps—never `bfill()`; (2) 2-day embargo gap between every training and test fold; (3) `RobustScaler` fit strictly inside each fold's `X_train`; and (4) flat noise rows (`|r| <= 0.25%`) dropped only from training folds while preserving 100% of out-of-sample test days.
3. **Q: Why port XGBoost to TypeScript instead of keeping FastAPI on Hugging Face Spaces?**
   - *A:* Free-tier Docker containers sleep after inactivity and add cross-origin latency. Because XGBoost trees are pure decision rules, porting the 250 JSON trees + `RobustScaler` to TypeScript eliminates the Python container completely while preserving **`5.11e-8`** numerical parity with `xgboost` in Python.
4. **Q: Why did you only evaluate XGBoost instead of comparing multiple model families?**
   - *A:* To stay within scope and focus deeply on leak-free validation, cross-language parity, and production resilience. We explicitly disclose this in `TECHNICAL_REPORT.md` (Stage 4–5) and define the exact protocol to benchmark L2 Logistic Regression, LightGBM, and a 1D-CNN on the same walk-forward folds next.
5. **Q: What happens if an external API (like Hugging Face or Twelve Data) hits a rate or billing limit?**
   - *A:* Every external dependency has a graceful, labeled fallback: Twelve Data → Yahoo Finance; Finnhub → Yahoo RSS; Hugging Face FinBERT (which hit HTTP 402 credits) → Groq batch financial scorer → offline lexicon; Groq briefing → deterministic rule-based template. The UI always displays which provider served the result.
6. **Q: How would you know in production if the model starts failing?**
   - *A:* `capstone/drift_and_feedback.py` logs every prediction and delayed next-day ground-truth return into SQLite (`predictions` + `feedback`) and monitors feature distributions via **PSI**. If any key feature crosses `PSI > 0.25` (`CRITICAL`), it triggers our offline retraining and export pipeline (`ml.data_loader` → `ml.train` → `ml.backtest` → `ml.export_artifacts`).
