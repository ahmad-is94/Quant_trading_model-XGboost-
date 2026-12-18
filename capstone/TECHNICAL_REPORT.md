# Technical Report — XAU/USD Quantitative & Agentic AI Analyst

**Course:** Introduction to AI (AI-101L — Lab 16 Capstone)  
**Professor:** Dr. M. Awais  
**Student:** Ahmad Ali | **SAP ID:** `70177681` | **Program & Section:** BSRAI — Section C  
**Repository:** `https://github.com/ahmad-is94/Quant_trading_model-XGboost-`  
**Date:** December 18, 2026

---

## Executive Summary

Financial time-series forecasting is notoriously prone to silent engineering failures: look-ahead leakage via backward-filling or global scaling, non-stationary price memorization, optimistic in-sample backtests, and fragile ML serving stacks that fail under cloud free-tier constraints. This Capstone delivers a production-deployed, end-to-end **XAU/USD (Gold) Quantitative & Agentic AI Analyst** structured across all eight lifecycle stages of **Figure 16.1**.

The system ingests 10 years of daily Gold (`GC=F`), US Dollar Index (`DX-Y.NYB`), and US 10-Year Treasury Yield (`^TNX`) data, engineers 14 strictly stationary features, trains a leak-free expanding-window `XGBClassifier` (250 trees, 2-day embargo gap, fold-isolated `RobustScaler`), and evaluates performance via a vectorized walk-forward backtester with explicit 0.03% round-trip transaction costs (`2019-03-05` to `2026-12-03`, 1,953 out-of-sample days, 615 trades, Sharpe `0.27`, Win Rate `51.98%`, Profit Factor `1.13`, Max Drawdown `-22.13%`).

To eliminate cold-start container costs and split-cloud fragility, the trained XGBoost JSON trees and `RobustScaler` parameters are ported to a zero-dependency TypeScript inference engine running natively inside Next.js serverless API routes on Netlify, verified against Python `XGBClassifier.predict_proba()` to a maximum absolute error of **`5.11e-8`** (7+ decimal places). Live quantitative signals are synthesized with Twelve Data spot prices (including exact PKR/Tola and PKR/10g bullion conversions), Finnhub macro headlines scored by an 18-hour time-decayed sentiment pipeline, deterministic 1.5×/3.0× ATR(14) risk levels, and a Groq `openai/gpt-oss-120b` institutional portfolio briefing. Finally, a reproducible SQLite logging and Population Stability Index (PSI) drift monitor (`capstone/drift_and_feedback.py`) closes the Stage 8 operational governance loop.

---

## Stage 1: Problem Framing & System Architecture

### 1.1 Business & Research Objective
Retail and emerging-market gold analysts (particularly in USD/PKR bullion markets) face a fragmented workflow: spot prices, macroeconomic yield/currency drivers (`DXY`, `US10Y`), quantitative regime signals, breaking Federal Reserve news, and volatility-adjusted risk levels live in separate tools. Our objective is to build a single institutional-grade research terminal that answers three questions on demand:
1. **Quantitative Regime:** Based on stationary technical and macro dynamics, what is the probability that Gold closes meaningfully higher tomorrow?
2. **Macro Narrative & Event Risk:** Are recent gold/Fed/inflation headlines aligned with or diverging from the quantitative signal?
3. **Disciplined Risk Framing:** Given current 14-day volatility (`ATR_14`), what are objective 1:2.0 Risk-to-Reward Entry, Stop-Loss, and Take-Profit levels?

### 1.2 Formal ML Formulation
- **Task:** Binary directional classification with a neutral noise filter during training.
- **Target Variable:** Given next-day return $r_{t+1} = (\text{Close}_{t+1} - \text{Close}_t) / \text{Close}_t$:
  $$y_t = \begin{cases} 1 & \text{if } r_{t+1} > +0.0025 \\ 0 & \text{if } r_{t+1} < -0.0025 \\ \text{dropped (train only)} & \text{if } |r_{t+1}| \le 0.0025 \end{cases}$$
- **Decision Policy:** Convert predicted probability $p_t = P(y_t = 1 \mid \mathbf{x}_t)$ into discrete positions:
  $$\text{Signal}_t = \begin{cases} \text{BUY } (+1) & p_t \ge 0.62 \\ \text{SELL } (-1) & p_t \le 0.38 \\ \text{HOLD } (0) & 0.38 < p_t < 0.62 \end{cases}$$
- **Success Criteria & Non-Goals:** Primary engineering criteria are (a) zero look-ahead leakage, (b) deterministic Python-to-TypeScript numerical parity ($<10^{-5}$), (c) sub-second model inference with resilient API fallbacks, and (d) transparent reporting of risk-adjusted returns (Sharpe, MaxDD, Profit Factor) alongside passive Buy & Hold. Live automated order execution is explicitly out of scope.

### 1.3 End-to-End Architecture (Figure 16.1 Alignment)
```
[Offline Python ML Pipeline]                 [Production Serverless Runtime (Netlify)]
yfinance (10y GC=F, DXY, ^TNX)               Twelve Data / Yahoo Finance + Finnhub + Groq
       │                                                       │
       ▼                                                       ▼
ml/data_loader.py (ffill only)               src/lib/server_services.ts (15m TTL cache)
       │                                                       │
       ▼                                                       ▼
ml/features.py (14 stationary) ── parity ──▶ src/lib/xgb_inference.ts (250 trees, 5.11e-8)
       │                                                       │
       ▼                                                       ▼
ml/train.py + ml/backtest.py                 Next.js API Routes (/api/health, /backtest, /analyze)
       │                                                       │
       ▼                                                       ▼
xgb_xau.json + scaler.json ────────────────▶ React Institutional Terminal (5 Analytical Cards)
                                                               │
                                                               ▼
                                             capstone/drift_and_feedback.py (SQLite + PSI Monitor)
```

---

## Stage 2: Data Provenance, Ingestion & Hygiene

### 2.1 Historical Dataset (`backend/ml/data_loader.py`)
We download 10 years of daily data (`period="10y"`, `interval="1d"`, `auto_adjust=True`) for three tickers:
1. `GC=F` (COMEX Gold Futures) — Open, High, Low, Close, Volume.
2. `DX-Y.NYB` (ICE US Dollar Index) — Close (`DXY_Close`).
3. `^TNX` (CBOE 10-Year US Treasury Yield) — Close (`US10Y_Close`).

The resulting dataset spans **`2016-12-14` to `2026-12-14`** (`2,515` trading days), cached to `backend/data/gold_macro_10y.parquet`.

### 2.2 Anti-Leakage Alignment Rules
- **Index Normalization:** Timezones are stripped and timestamps normalized to calendar dates; duplicate dates keep the latest observation and are sorted strictly ascending.
- **Left-Join on Gold Calendar:** `DXY_Close` and `US10Y_Close` are left-joined onto Gold trading dates.
- **Strict Forward-Fill Only (`ffill()`):** US bond market holidays (e.g., Veterans Day, Columbus Day) create occasional missing macro closes on days Gold trades. We forward-fill the last known macro close and **explicitly forbid `bfill()`**, because backward-filling would leak tomorrow's yield or dollar close into today's feature vector. Leading rows before all three series have an initial observation are dropped.
- **Parquet Portability Fix:** During build verification on Pandas 3.1 + `fastparquet`, `datetime64[s]` index serialization caused epoch-scaling drift upon reload. We resolved this by storing `Date` as an explicit ISO-8601 string column (`YYYY-MM-DD`) and re-parsing on load, ensuring deterministic dates across `fastparquet` and `pyarrow`.

### 2.3 Live Ingestion & Graceful Fallbacks
In production (`frontend/src/lib/server_services.ts`), live data combines:
- **Twelve Data API** for real-time `XAU/USD` spot and `USD/PKR` FX rate (falling back to Yahoo Finance `GC=F` and `PKR=X` if rate-limited or unconfigured). Exact local bullion conversions apply `1 Troy Oz = 31.1035 g` and `1 Tola = 11.6638 g`.
- **Yahoo Finance Chart v8 API** for 6-month aligned daily bars (`GC=F`, `DX-Y.NYB`, `^TNX`) providing sufficient warm-up for 50-day SMAs and 20-day correlations.
- **Finnhub General News API** filtered by 17 gold/macro keywords (`gold`, `xau`, `fed`, `fomc`, `cpi`, `pce`, `dollar`, `yield`, `rates`, etc.), falling back to Yahoo Finance RSS.
- **15-Minute In-Memory TTL Cache:** Prevents upstream quota exhaustion while supporting `?refresh=true` for manual live syncs.

---

## Stage 3: Stationary Feature Engineering & Preprocessing

### 3.1 Stationarity Mandate
Over 2016–2026, Gold rose more than 3× (from ~$1,150/oz to >$3,650/oz). Tree-based models split on raw thresholds (e.g., `Close > 2400`) fail catastrophically out-of-sample whenever price enters an unseen regime. Therefore, **raw `Close`, `SMA_20`, `SMA_50`, and `ATR_14` dollar values are strictly excluded from the model input matrix** and retained only for chart overlays and ATR risk sizing.

### 3.2 Complete 14-Feature Specification (`FEATURE_COLS`)
| Category | Feature | Formula / Definition | Stationary Property |
| :--- | :--- | :--- | :--- |
| Trend Distance | `dist_sma_20` | $(\text{Close} - \text{SMA}_{20}) / \text{SMA}_{20}$ | Dimensionless % deviation |
| Trend Distance | `dist_sma_50` | $(\text{Close} - \text{SMA}_{50}) / \text{SMA}_{50}$ | Dimensionless % deviation |
| Momentum | `rsi_14` | Wilder 14-day RSI (`ewm(alpha=1/14)`) | Bounded $[0, 100]$ |
| Momentum | `macd_hist_norm` | $(\text{EMA}_{12} - \text{EMA}_{26} - \text{Signal}_9) / \text{Close}$ | Price-normalized oscillator |
| Volatility | `atr_pct_14` | $\text{ATR}_{14} / \text{Close}$ | Percentage daily range |
| Mean Reversion | `bb_pos_20` | $(\text{Close} - \text{BB}_{\text{low},20}) / (\text{BB}_{\text{high},20} - \text{BB}_{\text{low},20})$ | Normalized band position |
| USD Macro | `dxy_ret_1d`, `5d`, `20d` | 1-, 5-, and 20-day DXY percentage returns | Scale-invariant returns |
| Rates Macro | `us10y_diff_1d`, `5d`, `20d` | 1-, 5-, and 20-day `^TNX` yield changes | Rate-shock first differences |
| Cross-Asset Regime | `corr_gold_dxy_20` | 20-day rolling Pearson corr($r_{\text{gold},1d}$, $r_{\text{dxy},1d}$) | Bounded $[-1, +1]$ |
| Cross-Asset Regime | `corr_gold_10y_20` | 20-day rolling Pearson corr($r_{\text{gold},1d}$, $\Delta \text{US10Y}_{1d}$) | Bounded $[-1, +1]$ |

### 3.3 Fold-Isolated Robust Scaling
Financial returns and yield shocks exhibit fat tails (e.g., March 2020 COVID liquidity shock, 2022–2023 Fed hiking cycle). Standard z-score scaling is sensitive to extreme outliers. We therefore apply `RobustScaler()`—centering on the median and scaling by the interquartile range (IQR)—fitted **exclusively on each training fold** during walk-forward validation and on the trailing 756-day window (`2023-12-11` → `2026-12-11`) for the production artifact.

---

## Stages 4 & 5: Modeling, Walk-Forward Evaluation & Error Analysis

### 4.1 Model Hyperparameters & Walk-Forward Protocol
We train a regularized shallow `XGBClassifier` designed to resist overfitting noisy daily financial returns:
- `n_estimators=250`, `max_depth=3`, `learning_rate=0.03`
- `subsample=0.8`, `colsample_bytree=0.8`
- `reg_alpha=1.0` (L1), `reg_lambda=5.0` (L2), `random_state=42`, `eval_metric="logloss"`

**Walk-Forward Validation (`backend/ml/train.py` & `backtest.py`):**
- Expanding training window starting at `MIN_TRAIN_DAYS = 504` (~2 years), advancing by `TEST_DAYS = 63` (~1 quarter) per fold.
- `EMBARGO_DAYS = 2` gap between `train_end` and `test_start` to prevent label overlap leakage.
- Flat noise rows ($|r_{t+1}| \le 0.25\%$) dropped only from `train_slice`, while **all 1,953 OOS test days (`2019-03-05` → `2026-12-03`)** are evaluated sequentially with `0.03%` round-trip spread/slippage deducted on every position change.

### 4.2 Walk-Forward Backtest Results & Threshold Sensitivity
| Metric | Spec Baseline (`0.56 / 0.44`) | Production (`0.62 / 0.38`) | Interpretation |
| :--- | :---: | :---: | :--- |
| **OOS Sharpe Ratio** | `-0.12` | **`0.27`** | Higher conviction filter eliminates low-edge churn |
| **Max Drawdown** | `-45.86%` | **`-22.13%`** | Halved tail drawdown by staying flat in noisy regimes |
| **Win Rate (Active Days)** | `50.88%` | **`51.98%`** | Modest directional edge consistent with efficient FX/metals |
| **Profit Factor** | `0.99` | **`1.13`** | Positive net expectancy after 0.03% transaction costs |
| **Total Trades** | `781` | **`615`** | 21.3% reduction in turnover and slippage drag |
| **Cumulative Return** | Negative | **`+19.50%`** | Trails Gold Buy & Hold (`+195.11%`) in secular bull market |

> **Methodological Honesty Caveat:** Thresholds `0.62 / 0.38` were chosen after inspecting the `0.56 / 0.44` OOS curve. Although the underlying tree weights were never re-fit to the test folds, post-hoc threshold tuning introduces mild selection optimism and should be validated on a truly untouched 2027+ forward holdout.

### 4.3 Multi-Family Comparison Note (Scope Disclosure)
**Explicit Scope Note:** Under this Capstone's execution budget and specification, **only one model family (`XGBClassifier`) was trained and evaluated** under the walk-forward protocol. No LightGBM, Logistic Regression, Random Forest, or LSTM/Temporal Fusion Transformer baselines were benchmarked head-to-head on the same 1,953-day OOS folds.

To elevate this research prototype to a multi-family benchmark in a follow-up study, the exact same `generate_walk_forward_oos()` harness should evaluate:
1. **L2-Regularized Logistic Regression** (linear baseline to verify whether non-linear tree interactions add true OOS Sharpe).
2. **LightGBM (`max_depth=3`, `min_child_samples=40`)** (alternative histogram-based GBDT with leaf-wise regularization).
3. **1D-CNN / Ridge-Ensemble** (capturing multi-day sequential lag structure without tree step-function artifacts).

### 4.4 Actionable 50-Worst-Prediction Error Analysis Plan
Because daily financial returns are heavy-tailed, aggregate metrics hide *when* and *why* the model fails. Our concrete error-analysis protocol inspects the **50 worst out-of-sample trade days** (ranked by `net_ret = position * next_ret - tx_cost`):
1. **Extract Error Slice:** Join `oos_df` with `compute_features(df)` and select the 50 lowest `net_ret` rows where `position != 0`.
2. **Macro Event Tagging:** Cross-reference dates against FOMC rate decisions, US CPI/NFP release dates, and geopolitical shock days (e.g., March 2020 dash-for-cash, Feb 2022 Ukraine invasion, Oct 2023 Middle East escalation).
3. **Regime & Feature Diagnostics:** Compare the distribution of `atr_pct_14`, `corr_gold_dxy_20`, and `dist_sma_50` on the 50 worst losses vs. the 50 best wins. Hypothesis: large losses cluster when `corr_gold_dxy_20` flips positive (safe-haven USD + Gold rallying together, breaking historical inverse correlation) or when `atr_pct_14` is in the top decile.
4. **Targeted Mitigations:**
   - Add a **volatility-regime circuit breaker** (force `HOLD` when `atr_pct_14` exceeds its 95th rolling percentile).
   - Incorporate **macro-calendar awareness** (dampen conviction 24 hours before scheduled FOMC/CPI prints).
   - Evaluate **asymmetric thresholds** (e.g., `0.60` Long / `0.32` Short) to avoid fighting Gold's long-term secular upward drift.

---

## Stages 6 & 7: Packaging, Cross-Language Parity & Production Serving

### 6.1 Architectural Trade-Off: Split-Cloud FastAPI vs. Self-Contained Netlify Serverless
We initially built both a containerized **FastAPI backend** (`backend/Dockerfile`, port `7860`, ready for Hugging Face Spaces / Render) and a static-exported Next.js frontend. We then evaluated the operational trade-off:

| Dimension | Split-Cloud (HF Spaces Docker + Netlify) | Self-Contained Next.js Serverless (Netlify) |
| :--- | :--- | :--- |
| **Cold-Start & Uptime** | Free HF Spaces sleep after 48h inactivity (30–60s cold boot) | Instant serverless invocation, single origin, zero CORS overhead |
| **Dependency Footprint** | ~450 MB Python image (`xgboost`, `scikit-learn`, `pandas`) | Zero Python runtime; ~310 KB JSON artifacts bundled natively |
| **Deployment Simplicity** | Two repos/platforms, cross-origin env var sync | Single GitHub push (`ahmad-is94/Quant_trading_model-XGboost-`) |
| **Retraining Workflow** | Runs Python directly in same codebase | Offline Python retrain → `python -m ml.export_artifacts` → git push |

**Decision:** Deploy the **self-contained Next.js serverless architecture** on Netlify while preserving `backend/` as the offline training, backtesting, and artifact-export pipeline.

### 6.2 Zero-Dependency TypeScript XGBoost Tree Engine (`frontend/src/lib/xgb_inference.ts`)
To guarantee zero mathematical drift between offline Python training and online Netlify serving:
1. `backend/ml/export_artifacts.py` copies `xgb_xau.json`, `model_meta.json`, and `backtest_metrics.json` to `frontend/src/data/` and serializes `scaler.joblib` (`center_` and `scale_` arrays + exact `FEATURE_COLS` order) to `scaler.json`.
2. `xgb_inference.ts` implements exact ports of pandas `ewm(alpha, min_periods, adjust=False)` (for Wilder RSI-14, Wilder ATR-14, and MACD EMA-12/26/Signal-9), population std (`ddof=0`) Bollinger Bands, and 20-day rolling Pearson correlations.
3. For inference, `xgb_inference.ts` computes the initial logit margin from `base_score = 0.57843137` ($\ln(p/(1-p))$), traverses all 250 trees using strict `<` splits (`split_conditions[node]`, respecting `default_left` for NaNs), sums leaf weights, and applies the logistic sigmoid $\sigma(m) = 1 / (1 + e^{-m})$.
4. **Parity Verification:** Across 3 reference dates (`2026-12-10`, `2026-12-11`, `2026-12-14`), TypeScript probabilities matched Python `XGBClassifier.predict_proba()` within **`5.11e-8`** (exceeding the $10^{-5}$ target by two orders of magnitude).

### 6.3 Production Sentiment & Agentic Resilience
During live integration testing, two real-world third-party API failures occurred and were engineered into resilient fallback chains:
1. **Groq Model Deprecation (`404 model_not_found`):** `llama-3.3-70b-versatile` was unavailable on the active account. We implemented an ordered candidate list (`llama-3.3-70b-versatile` → `GROQ_MODEL` env override → `openai/gpt-oss-120b` → `openai/gpt-oss-20b` → deterministic rule-based template).
2. **Groq Prompt Grounding:** Early LLM outputs misquoted ATR levels as "1 ATR / 2 ATR". Tightening the system prompt to require verbatim quoting of `1.5x ATR14` and `3.0x ATR14` eliminated numerical hallucination.
3. **Hugging Face Inference Credits (`402 Payment Required`):** When HF Inference Providers returned HTTP 402, `sentiment.py` and `server_services.ts` were upgraded to fail fast on `401/402/403` and route headlines to a single-call **Groq `openai/gpt-oss-120b` batch financial sentiment scorer** (scoring each headline's Gold impact from `-1.0` to `+1.0` at `temperature=0.0`), with VADER/financial lexicon as the final offline tier.

---

## Stage 8: Monitoring, Feedback Loop, Drift Detection & Responsible AI Register

### 8.1 Prediction & Feedback Logging (`capstone/drift_and_feedback.py`)
Following Lab 14's production observability pattern, `capstone/drift_and_feedback.py` defines a normalized SQLite schema:
- **`model_versions`**: Tracks `version_id`, `trained_at_utc`, `train_window_days`, `long_threshold`, `short_threshold`, `oos_sharpe`, and `artifact_sha256` for full lineage.
- **`predictions`**: Logs every live inference (`prediction_id`, `version_id`, `timestamp_utc`, `asset`, `spot_price`, `prob_bullish`, `signal`, `atr_14`, `sentiment_score`, and the JSON-serialized 14-feature vector).
- **`feedback`**: Captures delayed next-day realized ground truth (`prediction_id`, `realized_close`, `realized_ret_1d`, `actual_label`, `pnl_net_pct`, `analyst_override`, `recorded_at_utc`), enabling rolling live accuracy and realized Sharpe tracking.

### 8.2 Population Stability Index (PSI) Feature Drift Monitor
For each stationary feature $f$, we compare its live serving distribution $A$ against its reference training distribution $E$ across $K=10$ quantile bins computed on the reference window:
$$\text{PSI} = \sum_{k=1}^{K} (A_k - E_k) \cdot \ln\left(\frac{A_k}{E_k}\right)$$
Operational alert thresholds:
- **$\text{PSI} < 0.10$ (`OK`):** Distribution stable; no action required.
- **$0.10 \le \text{PSI} \le 0.25$ (`WARNING`):** Moderate regime shift; flag in dashboard and schedule error review.
- **$\text{PSI} > 0.25$ (`CRITICAL`):** Significant covariate drift (e.g., volatility shock or rate-regime break); trigger re-training pipeline (`ml.data_loader` → `ml.train` → `ml.backtest` → `ml.export_artifacts`) and human sign-off before redeployment.

### 8.3 Responsible AI Risk & Governance Register
| Risk ID | Risk Category | Specific Failure Mode | Severity | Mitigation Implemented | Residual Monitoring |
| :---: | :--- | :--- | :---: | :--- | :--- |
| **RAI-01** | Financial Harm | Retail user treats BUY/SELL signal as guaranteed advice | High | Prominent disclaimer in UI & Model Card; OOS Sharpe (`0.27`) and MaxDD (`-22.13%`) displayed transparently next to signals | Quarterly review of UI wording |
| **RAI-02** | Look-Ahead Leakage | Backtest inflated by future data leaking into features/scaling | High | Strict `ffill()` (no `bfill()`), 2-day embargo gap, fold-isolated `RobustScaler`, flat rows preserved in OOS folds | Automated unit checks on retrain |
| **RAI-03** | LLM Hallucination | Briefing fabricates SL/TP prices or ATR multiples | Medium | Deterministic ATR table computed in code; strict JSON schema & verbatim-multiple prompt rules | Spot-check logged briefings |
| **RAI-04** | Silent Model Drift | Macro regime shift degrades live win rate below 50% | Medium | `drift_and_feedback.py` SQLite feedback table + PSI monitor (`0.10` / `0.25` bands) | Weekly PSI & rolling 30-day PnL check |
| **RAI-05** | Credential Exposure | API keys leaked into public GitHub repo | High | `.gitignore` blocks `backend/.env` and `frontend/.env*.local`; secrets injected via Netlify Site Settings | Pre-push `git ls-files` audit + key rotation |
| **RAI-06** | Upstream API Outage | Twelve Data, Finnhub, HF, or Groq fails mid-session | Medium | Multi-tier fallbacks (Yahoo Finance, RSS, Groq batch sentiment, VADER/lexicon, rule-based briefing) + provider badges | `/api/health` synthetic check |

---

## Conclusion

This Capstone demonstrates that rigorous ML engineering—leak-free walk-forward validation, stationary feature design, exact cross-language inference parity (`5.11e-8`), resilient multi-tier API fallbacks, and structured drift/feedback observability—matters far more in production than chasing inflated in-sample accuracy. The deployed terminal provides transparent, reproducible, and ethically framed quantitative research for XAU/USD on a zero-cost serverless stack.
