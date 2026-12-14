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

- **Backend (Hugging Face Spaces / Render)**: Deploy `backend/` using `backend/Dockerfile` (exposes port `7860`). Set the 4 API keys as secrets/environment variables.
- **Frontend (Netlify)**: Connect `frontend/` (`netlify.toml` is preconfigured with `command = "npm run build"`, `publish = "out"`). Set `NEXT_PUBLIC_API_URL` to your deployed backend URL.
