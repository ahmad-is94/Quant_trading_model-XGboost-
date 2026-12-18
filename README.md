# XAU/USD Quantitative & Agentic AI Analyst

Multi-asset quantitative research terminal for Gold (`XAU/USD`), Silver (`XAG/USD`), Bitcoin (`BTC/USD`), Euro/USD (`EUR/USD`), and Nasdaq 100 (`QQQ`). Its split desk places the trained Gold walk-forward XGBoost model beside an independent candle-based technical consensus, with live sentiment and deduplicated Finnhub/Yahoo macro and market headlines. Candles and SMA overlays support `1H`, `4H`, `1D`, `1W`, and `1Y` views.

## Architecture

- **`backend/`**: FastAPI + Python 3.11+ ML pipeline (`yfinance`, `scikit-learn`, `xgboost`, `joblib`) and live services (`Twelve Data`, `Finnhub`, `Hugging Face Inference API`, `Groq`) with graceful zero-crash fallbacks.
- **`frontend/`**: Next.js 14 dashboard and server-side market-data/API routes (`lightweight-charts`, `recharts`, `tailwindcss`), deployed on Netlify with the Next.js plugin.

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
2. The root `netlify.toml` configures **Base directory:** `frontend`, **Build command:** `npm run build`, and the Next.js plugin.
3. In **Site configuration → Environment variables**, add `TWELVE_DATA_API_KEY`, `FINNHUB_API_KEY`, and `GROQ_API_KEY`. `HF_TOKEN` is optional and is used for Gold FinBERT sentiment; non-Gold sentiment prefers Groq. Keep these keys in Netlify settings, not in source files.
4. The Next.js server routes use Twelve Data first and Yahoo Finance as the market-data fallback. Redeploy after changing environment variables.

CLI alternative:

```bash
cd frontend
npm run build
cd ..
npx netlify-cli deploy --prod --build
```

> **HF_TOKEN permissions:** the token must be a *fine-grained* token with **"Make calls to Inference Providers"** enabled, otherwise FinBERT returns HTTP 403 and the app falls back to VADER.


for live demonstration   open this link...
https://personal-ai-model-xgal4.netlify.app/
Google drive link for live video demo..
https://drive.google.com/drive/folders/1gEcrG1GffcdamiKWre437vm-mzVWcshs
