"""Vectorized walk-forward backtester with spread/slippage costs."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from ml.train import generate_walk_forward_oos, prepare_dataset

BACKEND_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = BACKEND_DIR / "models"
METRICS_PATH = MODELS_DIR / "backtest_metrics.json"

LONG_THRESHOLD = 0.56
SHORT_THRESHOLD = 0.44
ROUND_TRIP_COST = 0.0003  # 0.03% spread/slippage per position change


def run_backtest(oos_df: pd.DataFrame) -> dict:
    """Compute vectorized strategy returns, risk metrics, and monthly equity curve."""
    df = oos_df.copy().sort_values("Date").reset_index(drop=True)

    # Signal: +1 Long, -1 Short, 0 Flat
    df["position"] = np.where(
        df["prob_bullish"] >= LONG_THRESHOLD,
        1,
        np.where(df["prob_bullish"] <= SHORT_THRESHOLD, -1, 0),
    )

    prev_pos = df["position"].shift(1).fillna(0)
    pos_changed = (df["position"] != prev_pos).astype(float)
    df["tx_cost"] = pos_changed * ROUND_TRIP_COST

    df["gross_ret"] = df["position"] * df["next_ret"]
    df["net_ret"] = df["gross_ret"] - df["tx_cost"]

    df["equity"] = (1.0 + df["net_ret"]).cumprod()
    df["benchmark_equity"] = (1.0 + df["next_ret"]).cumprod()

    # Annualized Sharpe ratio
    mean_ret = float(df["net_ret"].mean())
    std_ret = float(df["net_ret"].std(ddof=1))
    sharpe_ratio = (mean_ret / std_ret) * np.sqrt(252.0) if std_ret > 0 else 0.0

    # Max Drawdown (%)
    running_max = df["equity"].cummax()
    drawdown = (df["equity"] - running_max) / running_max
    max_drawdown_pct = abs(float(drawdown.min())) * 100.0

    # Trade-level / active-day metrics
    active = df[df["position"] != 0]
    total_trades = int((pos_changed > 0).sum())
    if len(active) > 0:
        wins = active[active["net_ret"] > 0]["net_ret"]
        losses = active[active["net_ret"] < 0]["net_ret"]
        win_rate_pct = (len(wins) / len(active)) * 100.0
        gross_profit = float(wins.sum())
        gross_loss = abs(float(losses.sum()))
        profit_factor = gross_profit / gross_loss if gross_loss > 0 else 2.0
    else:
        win_rate_pct = 0.0
        profit_factor = 0.0

    # Monthly equity curve points
    monthly_df = df.set_index("Date")[["equity", "benchmark_equity"]].resample("ME").last().dropna()
    equity_curve = [
        {
            "date": idx.strftime("%Y-%m-%d"),
            "strategy": round(float(row["equity"]), 4),
            "benchmark": round(float(row["benchmark_equity"]), 4),
        }
        for idx, row in monthly_df.iterrows()
    ]

    total_return_pct = (float(df["equity"].iloc[-1]) - 1.0) * 100.0
    benchmark_return_pct = (float(df["benchmark_equity"].iloc[-1]) - 1.0) * 100.0

    metrics = {
        "sharpe_ratio": round(float(sharpe_ratio), 2),
        "max_drawdown_pct": round(float(max_drawdown_pct), 2),
        "win_rate_pct": round(float(win_rate_pct), 2),
        "profit_factor": round(float(profit_factor), 2),
        "total_trades": total_trades,
        "total_return_pct": round(float(total_return_pct), 2),
        "benchmark_return_pct": round(float(benchmark_return_pct), 2),
        "oos_start_date": df["Date"].min().strftime("%Y-%m-%d"),
        "oos_end_date": df["Date"].max().strftime("%Y-%m-%d"),
        "oos_days": int(len(df)),
        "equity_curve": equity_curve,
    }
    return metrics


def main() -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    df = prepare_dataset(use_cache=True)
    oos_df = generate_walk_forward_oos(df)
    metrics = run_backtest(oos_df)
    METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"Saved backtest metrics to {METRICS_PATH}")
    print(
        f"Sharpe: {metrics['sharpe_ratio']} | MaxDD: {metrics['max_drawdown_pct']}% | "
        f"WinRate: {metrics['win_rate_pct']}% | PF: {metrics['profit_factor']} | "
        f"Trades: {metrics['total_trades']}"
    )


if __name__ == "__main__":
    main()
