"""Historical and recent Gold + Macro data loader using yfinance."""

from __future__ import annotations

from pathlib import Path
import pandas as pd
import yfinance as yf

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BACKEND_DIR / "data"
CACHE_PATH = DATA_DIR / "gold_macro_10y.parquet"

TICKERS = {
    "gold": "GC=F",
    "dxy": "DX-Y.NYB",
    "us10y": "^TNX",
}


def _extract_ohlcv(df: pd.DataFrame, ticker: str) -> pd.DataFrame:
    """Normalize yfinance output (handles both single and MultiIndex columns)."""
    if df is None or df.empty:
        raise ValueError(f"No data returned from yfinance for {ticker}")

    if isinstance(df.columns, pd.MultiIndex):
        # yfinance >= 0.2.50 returns (Price, Ticker) MultiIndex
        if ticker in df.columns.get_level_values(-1):
            df = df.xs(ticker, axis=1, level=-1)
        elif ticker in df.columns.get_level_values(0):
            df = df.xs(ticker, axis=1, level=0)
        else:
            df.columns = df.columns.get_level_values(0)

    df = df.copy()
    df.index = pd.to_datetime(df.index).tz_localize(None).normalize()
    df = df[~df.index.duplicated(keep="last")].sort_index()
    return df


def fetch_aligned_gold_macro(period: str = "10y") -> pd.DataFrame:
    """Download Gold, DXY, and US10Y daily data and align strictly without look-ahead."""
    gold_raw = yf.download(
        TICKERS["gold"], period=period, interval="1d", auto_adjust=True, progress=False
    )
    dxy_raw = yf.download(
        TICKERS["dxy"], period=period, interval="1d", auto_adjust=True, progress=False
    )
    tnx_raw = yf.download(
        TICKERS["us10y"], period=period, interval="1d", auto_adjust=True, progress=False
    )

    gold = _extract_ohlcv(gold_raw, TICKERS["gold"])
    dxy = _extract_ohlcv(dxy_raw, TICKERS["dxy"])
    tnx = _extract_ohlcv(tnx_raw, TICKERS["us10y"])

    required_cols = ["Open", "High", "Low", "Close", "Volume"]
    for col in required_cols:
        if col not in gold.columns:
            raise ValueError(f"Missing column {col} in Gold data")

    aligned = gold[required_cols].copy()
    aligned = aligned.join(dxy[["Close"]].rename(columns={"Close": "DXY_Close"}), how="left")
    aligned = aligned.join(tnx[["Close"]].rename(columns={"Close": "US10Y_Close"}), how="left")

    # Strictly forward-fill macro holiday gaps; NEVER use bfill() to prevent look-ahead leakage
    aligned["DXY_Close"] = aligned["DXY_Close"].ffill()
    aligned["US10Y_Close"] = aligned["US10Y_Close"].ffill()

    # Drop any leading rows before all series have an initial observation or invalid gold rows
    aligned = aligned.dropna(subset=["Open", "High", "Low", "Close", "DXY_Close", "US10Y_Close"])
    aligned["Volume"] = aligned["Volume"].fillna(0.0)
    aligned.columns.name = None
    aligned.index.name = "Date"
    return aligned


def load_gold_macro_10y(use_cache: bool = True) -> pd.DataFrame:
    """Load 10y Gold + Macro dataset from parquet cache or download and cache it."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if use_cache and CACHE_PATH.exists():
        df = pd.read_parquet(CACHE_PATH)
        if "Date" in df.columns:
            df["Date"] = pd.to_datetime(df["Date"])
            df = df.set_index("Date")
        else:
            df.index = pd.to_datetime(df.index)
        return df.sort_index()

    df = fetch_aligned_gold_macro(period="10y")
    to_save = df.copy()
    to_save.insert(0, "Date", to_save.index.strftime("%Y-%m-%d"))
    to_save.reset_index(drop=True).to_parquet(CACHE_PATH, index=False)
    return df


if __name__ == "__main__":
    dataset = load_gold_macro_10y(use_cache=False)
    print(f"Saved {len(dataset)} rows to {CACHE_PATH}")
    print(f"Date range: {dataset.index.min().date()} -> {dataset.index.max().date()}")
    print(dataset.tail(3))
