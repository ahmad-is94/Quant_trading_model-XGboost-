# AI-101L Lab 16 Capstone — XAU/USD Quantitative & Agentic AI Analyst

- **Student:** Ahmad Ali (`70177681`)
- **Repository:** `https://github.com/ahmad-is94/Quant_trading_model-XGboost-`
- **Live Deployment:** Deployed as a 100% self-contained Next.js serverless application on **Netlify** (zero external Python server required at runtime; `xgb_xau.json` + `scaler.json` execute natively in TypeScript with `5.11e-8` parity against Python `XGBClassifier.predict_proba()`).

---

## Capstone Package Contents (`capstone/`)

| File | Description |
| :--- | :--- |
| [`MODEL_CARD.md`](./MODEL_CARD.md) | Model purpose, 10y data provenance, leak-proof walk-forward OOS metrics (`0.62 / 0.38`), TS parity (`5.11e-8`), limitations, ethics, and version history. |
| [`TECHNICAL_REPORT.md`](./TECHNICAL_REPORT.md) | Complete 8-stage technical report (Figure 16.1) covering problem framing, data hygiene, stationary features, single-family disclosure + 50-worst-prediction error plan, Netlify serverless trade-offs, and Responsible AI Register. |
| [`drift_and_feedback.py`](./drift_and_feedback.py) | Seeded, zero-dependency Python script implementing the Lab 14 SQLite schema (`model_versions`, `predictions`, `feedback`) and PSI drift detection (`<0.10`, `0.10–0.25`, `>0.25`) with a built-in smoke test. |
| [`DEMO_RUNBOOK.md`](./DEMO_RUNBOOK.md) | Structured 15-minute Capstone defense script (5 min slides, 5 min live product walkthrough, 5 min Q&A with prepared defense answers). |

---

## Single-Command Local Verification

### 1. Run Stage 8 Drift & Feedback Smoke Test (No external packages required)
```bash
python capstone/drift_and_feedback.py
```
Expected output: verifies 30 logged predictions + 30 joined feedback rows in SQLite and confirms all three PSI drift bands (`OK < 0.10`, `WARNING 0.10–0.25`, `CRITICAL > 0.25`) pass deterministically (`SEED = 42`).

### 2. Optional — Run Local Full-Stack App (Standalone Next.js)
```bash
cd frontend
npm install
npm run build
npm run start
```
Then open `http://localhost:3000` (and verify `http://localhost:3000/api/health`, `/api/backtest`, and `/api/analyze`).

> **Note on Deployment Safety:** All Capstone governance files are strictly isolated inside `capstone/` so the production Netlify build (`frontend/`) and offline training pipeline (`backend/`) remain completely untouched.
