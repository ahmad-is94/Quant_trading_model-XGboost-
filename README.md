# XAU/USD Quantitative & Agentic AI Analyst

End-to-end institutional Gold (`XAU/USD`) quantitative research terminal combining a leak-free walk-forward XGBoost model, FinBERT macro news sentiment, ATR-based risk management, and a Groq `llama-3.3-70b-versatile` portfolio manager briefing.

## Architecture

- **`backend/`**: FastAPI + Python 3.11+ ML pipeline (`yfinance`, `scikit-learn`, `xgboost`, `joblib`) and live services (`Twelve Data`, `Finnhub`, `Hugging Face Inference API`, `Groq`) with graceful zero-crash fallbacks.
- **`frontend/`**: Next.js 14 static-exportable (`output: 'export'`) institutional dark-slate & gold dashboard (`lightweight-charts`, `recharts`, `tailwindcss`).

## Quick Start (Local)

### 1. Backend

```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env  # Add GROQ_API_KEY, HF_TOKEN, FINNHUB_API_KEY, TWELVE_DATA_API_KEY

# Stage 1-3: Download 10y data, train XGBoost, and run walk-forward backtester
python -m ml.data_loader
python -m ml.train
python -m ml.backtest

# Stage 4: Start FastAPI server
uvicorn main:app --host 0.0.0.0 --port 8000
```

### 2. Frontend

```bash
cd frontend
npm install
# Optional: set NEXT_PUBLIC_API_URL=http://localhost:8000 in .env.local
npm run dev
```

Open `http://localhost:3000`.

## Cloud Deployment (Split-Cloud)

### Backend → Hugging Face Spaces (Docker)

1. Create a new Space at https://huggingface.co/new-space → SDK **Docker** → name e.g. `xau-quant-analyst-api`.
2. In the Space **Settings → Variables and secrets**, add secrets: `GROQ_API_KEY`, `HF_TOKEN`, `FINNHUB_API_KEY`, `TWELVE_DATA_API_KEY`.
3. Push the **contents of `backend/`** (it already contains the Space `README.md` front-matter, `Dockerfile` on port `7860`, trained `models/`, and cached `data/`):

```bash
git clone https://huggingface.co/spaces/<user>/xau-quant-analyst-api hf-space
cp -r backend/* backend/.dockerignore hf-space/   # never copy backend/.env or .venv
cd hf-space
git lfs install && git lfs track "*.parquet" "*.joblib"
git add . && git commit -m "Deploy backend" && git push
```

4. Verify: `https://<user>-xau-quant-analyst-api.hf.space/health`.

### Frontend → Netlify

1. Netlify → **Add new site → Import from Git** (or `netlify deploy`).
2. **Base directory:** `frontend` · **Build command:** `npm run build` · **Publish directory:** `out` (pre-set in `frontend/netlify.toml`).
3. **Environment variable:** `NEXT_PUBLIC_API_URL=https://<user>-xau-quant-analyst-api.hf.space` (it is baked in at build time, so redeploy after changing it).

CLI alternative:

```bash
cd frontend
set NEXT_PUBLIC_API_URL=https://<user>-xau-quant-analyst-api.hf.space   # PowerShell: $env:NEXT_PUBLIC_API_URL="..."
npm run build
npx netlify-cli deploy --prod --dir=out
```

> **HF_TOKEN permissions:** the token must be a *fine-grained* token with **"Make calls to Inference Providers"** enabled, otherwise FinBERT returns HTTP 403 and the app falls back to VADER.
