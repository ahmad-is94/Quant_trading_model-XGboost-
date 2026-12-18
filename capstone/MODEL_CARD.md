# Model Card — XAU/USD Quantitative & Agentic AI Analyst (`xgb_xau`)

| Field | Value |
| :--- | :--- |
| **Model Name** | `xgb_xau` (Walk-Forward Stationary XGBoost Classifier for Gold / XAU/USD) |
| **Repository** | `ahmad-is94/Quant_trading_model-XGboost-` |
| **Author** | Ahmad Ali (Student ID: `70177681`) |
| **Course / Lab** | AI-101L — Lab 16 Capstone |
| **Model Version** | `v1.1.0` (`trained_at_utc: 2026-12-14T15:38:35Z`) |
| **Model Type** | Gradient-Boosted Decision Trees (`xgboost.XGBClassifier`, 250 trees, `max_depth=3`) |
| **License / Status** | Academic Research & Educational Decision-Support Prototype (Not Financial Advice) |

---

## 1. Model Purpose & Overview

`xgb_xau` predicts the next-trading-day directional regime of Spot Gold (`XAU/USD`) using **strictly stationary** technical and cross-asset macroeconomic features (US Dollar Index `DXY` and US 10-Year Treasury Yield `US10Y`). It outputs a calibrated bullish probability $P(\text{Bullish}) \in [0, 1]$ mapped to three discrete research signals:

- **BUY (Long):** $P(\text{Bullish}) \ge 0.62$
- **SELL (Short):** $P(\text{Bullish}) \le 0.38$
- **HOLD (Neutral / Flat):** $0.38 < P(\text{Bullish}) < 0.62$

In production, the quantitative signal is paired with:
1. **ATR(14) Risk Framework:** 1.5× ATR Stop-Loss and 3.0× ATR Take-Profit (1:2.0 Risk-to-Reward).
2. **Time-Decayed Macro Sentiment Engine:** Finnhub live headlines (Yahoo Finance RSS fallback) scored via Hugging Face `ProsusAI/finbert` → Groq `openai/gpt-oss-120b` batch financial sentiment fallback → offline lexicon/VADER fallback, aggregated with an 18-hour exponential decay half-life.
3. **Agentic Portfolio Manager Briefing:** Groq LLM (`openai/gpt-oss-120b`) synthesizing structured JSON outputs into a 3-section institutional briefing (*Macro & Technical Alignment*, *Sentiment & Event Risk*, *Execution & Risk Plan*).

---

## 2. Data Provenance & Split Hygiene

### 2.1 Training & Backtesting Dataset
- **Sources:** 10 years of daily OHLCV and macro closes fetched programmatically via `yfinance` and cached to `backend/data/gold_macro_10y.parquet` (2,515 aligned rows from `2016-12-14` to `2026-12-14`):
  - **Gold Futures (`GC=F`)** — OHLCV proxy for `XAU/USD`.
  - **US Dollar Index (`DX-Y.NYB`)** — Daily close.
  - **US 10-Year Treasury Yield (`^TNX`)** — Daily close.
- **Alignment & Leakage Prevention:**
  - Macro series are left-joined onto Gold trading dates and forward-filled strictly with `ffill()` (**never** `bfill()`) so holiday gaps never leak future macro closes backward.
  - Stationary features (`compute_features`) never pass raw dollar prices (`Close`, `SMA`, `ATR`) into XGBoost, preventing non-stationary regime memorization as Gold moved from ~$1,150/oz to >$3,600/oz over the decade.
  - Next-day return target $r_{t+1} = (\text{Close}_{t+1} - \text{Close}_t)/\text{Close}_t$ assigns `1` if $r_{t+1} > +0.0025$, `0` if $r_{t+1} < -0.0025$, and drops flat noise rows ($|r_{t+1}| \le 0.0025$) **only inside training folds** while retaining 100% of rows in out-of-sample test folds.

### 2.2 Live Inference Data Sources
- **Spot Prices & FX:** Twelve Data API (`XAU/USD`, `USD/PKR` for PKR/Tola & PKR/10g conversions) with automatic fallback to Yahoo Finance (`GC=F`, `PKR=X`).
- **Historical Context Window:** Yahoo Finance 6-month daily bars (`GC=F`, `DX-Y.NYB`, `^TNX`) for 50-day SMA and 20-day correlation warm-up.
- **News & LLM Synthesis:** Finnhub General/Macro News API (Yahoo Finance RSS fallback) and Groq Cloud API (`openai/gpt-oss-120b`).

### 2.3 Walk-Forward Validation Protocol
- **Expanding Window:** Minimum 504 trading days (~2 years) initial training window, **2-day embargo gap** between train and test to eliminate autocorrelation leakage, and **63-day (~1 quarter) out-of-sample test folds** stepping forward across the full 10-year history.
- **Fold-Isolated Scaling:** `sklearn.preprocessing.RobustScaler()` is fit strictly on `X_train` inside each fold and applied via `.transform()` to `X_test`.
- **Production Artifact Window:** Final `RobustScaler` + `XGBClassifier` fit on the most recent 756 trading days (`2023-12-11` to `2026-12-11`, 612 non-neutral samples, `positive_class_ratio = 0.5784`).

---

## 3. Quantitative Evaluation & Parity Verification

### 3.1 Out-of-Sample Walk-Forward Backtest (`2019-03-05` → `2026-12-03`)
All metrics include a **0.03% round-trip spread/slippage penalty** deducted on every position change across **1,953 out-of-sample trading days**:

| Metric | Baseline Thresholds (`0.56 / 0.44`) | Production Thresholds (`0.62 / 0.38`) |
| :--- | :---: | :---: |
| **Annualized Sharpe Ratio** | `-0.12` | **`0.27`** |
| **Max Drawdown** | `-45.86%` | **`-22.13%`** |
| **Active-Day Win Rate** | `50.88%` | **`51.98%`** |
| **Profit Factor** | `0.99` | **`1.13`** |
| **Total Trades (Position Changes)** | `781` | **`615`** |
| **Cumulative Strategy Return** | Negative | **`+19.50%`** |
| **Gold Buy & Hold Benchmark Return** | `+195.11%` | **`+195.11%`** |

### 3.2 Top 5 Production Feature Importances (`model_meta.json`)
| Rank | Feature | Importance | Economic Intuition |
| :---: | :--- | :---: | :--- |
| 1 | `atr_pct_14` | `7.94%` | Volatility regime normalization (14-day ATR / Close) |
| 2 | `dxy_ret_5d` | `7.80%` | Weekly US Dollar momentum (inverse driver of Gold) |
| 3 | `us10y_diff_5d` | `7.48%` | Weekly real/nominal rate shock proxy |
| 4 | `macd_hist_norm` | `7.47%` | Normalized short-term trend acceleration |
| 5 | `us10y_diff_1d` | `7.47%` | Daily Treasury yield shock |

### 3.3 Python-to-TypeScript Inference Parity
For zero-backend serverless deployment on Netlify, `xgb_xau.json` (250 trees) and `scaler.json` (`center`, `scale`) are executed directly in TypeScript (`frontend/src/lib/xgb_inference.ts`). Verification against Python `XGBClassifier.predict_proba()` on the 3 latest rows confirmed **numerical parity to 7+ decimal places**:

| Date | Python `predict_proba` | TypeScript `predictBullishProbability` | Absolute Difference |
| :--- | :---: | :---: | :---: |
| `2026-12-10` | `0.29656646` | `0.29656643` | `2.89e-8` |
| `2026-12-11` | `0.25037137` | `0.25037142` | `5.11e-8` |
| `2026-12-14` | `0.37315160` | `0.37315161` | `1.19e-8` |

---

## 4. Intended Uses & Out-of-Scope Uses

### Intended Uses
- Educational and quantitative research demonstration of leak-free time-series ML, walk-forward validation, cross-language model portability, and LLM-augmented decision support.
- Macro regime visualization (combining XAU/USD, PKR/Tola conversion, DXY, US10Y, ATR levels, and macro news sentiment).

### Out-of-Scope Uses
- **Autonomous live trading or capital allocation without human oversight.** A Sharpe ratio of `0.27` with `-22.13%` max drawdown underperforms passive Gold Buy & Hold (`+195.11%`) during strong secular bull markets and is **not** suitable for leveraged retail trading.
- **Intraday / high-frequency scalping.** The model is trained exclusively on daily close-to-close bars.
- **Guaranteed financial advice or fiduciary portfolio management.**

---

## 5. Known Limitations, Risks & Ethical Considerations

1. **Post-Hoc Threshold Optimism:** Tightening decision thresholds from `0.56 / 0.44` to `0.62 / 0.38` improved OOS Sharpe (`-0.12 → 0.27`) and cut drawdown (`-45.86% → -22.13%`), but because thresholds were selected after observing the 2019–2026 OOS curve, true forward performance may revert toward lower Sharpe.
2. **Secular Trend Underperformance:** Daily directional classifiers frequently go short or flat during multi-year central-bank gold accumulation cycles, trailing passive buy-and-hold (`+19.50%` vs `+195.11%`).
3. **Single Model Family:** Only `XGBClassifier` was evaluated under the walk-forward protocol (see `TECHNICAL_REPORT.md` Stage 4–5 for the multi-family roadmap).
4. **LLM Hallucination Risk:** Groq briefings can misstate quantitative multiples if unconstrained. System prompts explicitly enforce quoting `1.5x ATR14` and `3.0x ATR14` levels verbatim, and all numerical tables are computed deterministically outside the LLM.
5. **External API Dependencies & Transparency:** Free-tier limits (e.g., Hugging Face HTTP 402 credits) trigger automatic, labeled fallbacks (`Groq openai/gpt-oss-120b` → offline lexicon) so users always see which engine produced each score.
6. **Ethical Disclosure:** The UI displays a persistent disclaimer (*"Quantitative research output only. Not investment advice."*) and avoids fabricated certainty or deceptive backtest cherry-picking.

---

## 6. Version History

| Version | Date (UTC) | Summary of Changes |
| :--- | :--- | :--- |
| `v1.0.0` | `2026-12-14` | Initial 10y data pipeline, 14 stationary features, walk-forward XGBoost (`0.56 / 0.44`), FastAPI + Next.js static export. |
| `v1.0.1` | `2026-12-14` | Added Groq model fallback (`openai/gpt-oss-120b`), strict ATR prompt grounding, and Groq batch sentiment fallback on HF HTTP 402. |
| `v1.1.0` | `2026-12-14` | Updated Long/Short thresholds to `0.62 / 0.38` (`Sharpe 0.27`, `MaxDD -22.13%`), exported `xgb_xau.json` + `scaler.json` to TypeScript (`5.11e-8` parity), migrated to self-contained Next.js serverless API routes on Netlify. |
| `v1.1.1` | `2026-12-18` | Added Lab 16 Capstone governance package (`MODEL_CARD.md`, `TECHNICAL_REPORT.md`, `drift_and_feedback.py`, `DEMO_RUNBOOK.md`). |
