"""Stage 8 Monitoring, Feedback Loop & PSI Drift Detection (Lab 14 / Lab 16 Capstone).

Zero-dependency, seeded, reproducible SQLite logging and Population Stability Index (PSI)
drift monitor for the XAU/USD Quantitative & Agentic AI Analyst (xgb_xau v1.1.0).

Run directly for self-check smoke test:
    python capstone/drift_and_feedback.py
"""

from __future__ import annotations

import hashlib
import json
import math
import random
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Sequence

SEED = 42
PSI_WARN_THRESHOLD = 0.10
PSI_CRIT_THRESHOLD = 0.25

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS model_versions (
    version_id TEXT PRIMARY KEY,
    model_type TEXT NOT NULL,
    trained_at_utc TEXT NOT NULL,
    train_window_days INTEGER NOT NULL,
    long_threshold REAL NOT NULL,
    short_threshold REAL NOT NULL,
    oos_sharpe REAL NOT NULL,
    artifact_sha256 TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS predictions (
    prediction_id INTEGER PRIMARY KEY AUTOINCREMENT,
    version_id TEXT NOT NULL,
    timestamp_utc TEXT NOT NULL,
    asset TEXT NOT NULL,
    spot_price REAL NOT NULL,
    prob_bullish REAL NOT NULL,
    signal TEXT NOT NULL CHECK (signal IN ('BUY', 'SELL', 'HOLD')),
    atr_14 REAL NOT NULL,
    sentiment_score REAL NOT NULL,
    features_json TEXT NOT NULL,
    FOREIGN KEY (version_id) REFERENCES model_versions (version_id)
);

CREATE TABLE IF NOT EXISTS feedback (
    feedback_id INTEGER PRIMARY KEY AUTOINCREMENT,
    prediction_id INTEGER NOT NULL UNIQUE,
    realized_close REAL NOT NULL,
    realized_ret_1d REAL NOT NULL,
    actual_label INTEGER CHECK (actual_label IN (0, 1)),
    pnl_net_pct REAL NOT NULL,
    analyst_override TEXT,
    recorded_at_utc TEXT NOT NULL,
    FOREIGN KEY (prediction_id) REFERENCES predictions (prediction_id)
);
"""


def init_db(db_path: str | Path = ":memory:") -> sqlite3.Connection:
    """Initialize SQLite connection with Lab 14 monitoring schema."""
    conn = sqlite3.connect(str(db_path))
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.executescript(SCHEMA_SQL)
    conn.commit()
    return conn


def compute_artifact_sha256(artifact_path: Path) -> str:
    """Compute SHA-256 of xgb_xau.json if available, else deterministic fallback hash."""
    if artifact_path.exists():
        return hashlib.sha256(artifact_path.read_bytes()).hexdigest()
    return hashlib.sha256(b"xgb_xau_v1.1.0_placeholder").hexdigest()


def register_model_version(
    conn: sqlite3.Connection,
    version_id: str,
    model_type: str,
    trained_at_utc: str,
    train_window_days: int,
    long_threshold: float,
    short_threshold: float,
    oos_sharpe: float,
    artifact_sha256: str,
) -> None:
    conn.execute(
        """
        INSERT OR REPLACE INTO model_versions (
            version_id, model_type, trained_at_utc, train_window_days,
            long_threshold, short_threshold, oos_sharpe, artifact_sha256
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            version_id,
            model_type,
            trained_at_utc,
            train_window_days,
            long_threshold,
            short_threshold,
            oos_sharpe,
            artifact_sha256,
        ),
    )
    conn.commit()


def log_prediction(
    conn: sqlite3.Connection,
    version_id: str,
    timestamp_utc: str,
    asset: str,
    spot_price: float,
    prob_bullish: float,
    signal: str,
    atr_14: float,
    sentiment_score: float,
    features: dict[str, float],
) -> int:
    cur = conn.execute(
        """
        INSERT INTO predictions (
            version_id, timestamp_utc, asset, spot_price, prob_bullish,
            signal, atr_14, sentiment_score, features_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            version_id,
            timestamp_utc,
            asset,
            spot_price,
            prob_bullish,
            signal,
            atr_14,
            sentiment_score,
            json.dumps(features, sort_keys=True),
        ),
    )
    conn.commit()
    return int(cur.lastrowid)


def log_feedback(
    conn: sqlite3.Connection,
    prediction_id: int,
    realized_close: float,
    realized_ret_1d: float,
    actual_label: int | None,
    pnl_net_pct: float,
    recorded_at_utc: str,
    analyst_override: str | None = None,
) -> None:
    conn.execute(
        """
        INSERT OR REPLACE INTO feedback (
            prediction_id, realized_close, realized_ret_1d, actual_label,
            pnl_net_pct, analyst_override, recorded_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            prediction_id,
            realized_close,
            realized_ret_1d,
            actual_label,
            pnl_net_pct,
            analyst_override,
            recorded_at_utc,
        ),
    )
    conn.commit()


def _quantile_edges(values: Sequence[float], num_bins: int = 10) -> list[float]:
    """Compute interior quantile bin edges from reference sample."""
    sorted_vals = sorted(values)
    n = len(sorted_vals)
    if n < 2:
        raise ValueError("Reference sample must contain at least 2 observations.")
    edges: list[float] = []
    for k in range(1, num_bins):
        pos = (k / num_bins) * (n - 1)
        lo = int(math.floor(pos))
        hi = int(math.ceil(pos))
        frac = pos - lo
        edges.append(sorted_vals[lo] * (1.0 - frac) + sorted_vals[hi] * frac)
    return edges


def _bin_proportions(values: Sequence[float], edges: Sequence[float], eps: float = 1e-6) -> list[float]:
    """Assign observations to quantile bins and return smoothed proportions."""
    num_bins = len(edges) + 1
    counts = [0] * num_bins
    for v in values:
        placed = False
        for i, edge in enumerate(edges):
            if v <= edge:
                counts[i] += 1
                placed = True
                break
        if not placed:
            counts[-1] += 1
    total = len(values)
    return [max(c / total, eps) for c in counts]


def compute_psi(
    expected: Sequence[float],
    actual: Sequence[float],
    num_bins: int = 10,
    eps: float = 1e-6,
) -> float:
    """Compute Population Stability Index (PSI) between reference and live feature samples."""
    if not expected or not actual:
        raise ValueError("Both expected and actual samples must be non-empty.")
    edges = _quantile_edges(expected, num_bins=num_bins)
    exp_props = _bin_proportions(expected, edges, eps=eps)
    act_props = _bin_proportions(actual, edges, eps=eps)
    psi = sum((a - e) * math.log(a / e) for e, a in zip(exp_props, act_props))
    return round(float(psi), 6)


def classify_psi(psi: float) -> str:
    """Classify PSI severity according to standard monitoring thresholds."""
    if psi < PSI_WARN_THRESHOLD:
        return "OK"
    if psi <= PSI_CRIT_THRESHOLD:
        return "WARNING"
    return "CRITICAL"


def summarize_live_performance(conn: sqlite3.Connection) -> dict[str, float | int]:
    """Join predictions and feedback to report realized win rate and cumulative net PnL."""
    rows = conn.execute(
        """
        SELECT p.signal, f.pnl_net_pct
        FROM predictions p
        INNER JOIN feedback f ON p.prediction_id = f.prediction_id
        WHERE p.signal IN ('BUY', 'SELL')
        """
    ).fetchall()
    active_trades = len(rows)
    wins = sum(1 for _, pnl in rows if pnl > 0)
    cum_pnl_pct = sum(pnl for _, pnl in rows)
    win_rate = (wins / active_trades * 100.0) if active_trades > 0 else 0.0
    return {
        "active_trades": active_trades,
        "win_rate_pct": round(win_rate, 2),
        "cum_pnl_pct": round(cum_pnl_pct, 4),
    }


def run_smoke_test() -> None:
    """Deterministic self-check verifying SQLite schema, joins, and all 3 PSI bands."""
    rng = random.Random(SEED)
    repo_root = Path(__file__).resolve().parent.parent
    artifact_sha = compute_artifact_sha256(repo_root / "frontend" / "src" / "data" / "xgb_xau.json")

    conn = init_db(":memory:")
    register_model_version(
        conn=conn,
        version_id="xgb_xau_v1.1.0",
        model_type="XGBClassifier",
        trained_at_utc="2026-12-14T15:38:35+00:00",
        train_window_days=756,
        long_threshold=0.62,
        short_threshold=0.38,
        oos_sharpe=0.27,
        artifact_sha256=artifact_sha,
    )

    # 1. Log 30 seeded predictions + delayed next-day ground-truth feedback
    base_dt = datetime(2026, 11, 15, 16, 0, tzinfo=timezone.utc)
    price = 3650.0
    for day in range(30):
        ts = (base_dt + timedelta(days=day)).isoformat()
        prob = max(0.05, min(0.95, rng.gauss(0.50, 0.16)))
        signal = "BUY" if prob >= 0.62 else ("SELL" if prob <= 0.38 else "HOLD")
        atr_14 = round(rng.uniform(85.0, 125.0), 2)
        sent = round(rng.uniform(-0.6, 0.6), 3)
        feats = {
            "atr_pct_14": round(atr_14 / price, 5),
            "dxy_ret_5d": round(rng.gauss(0.0, 0.01), 5),
            "us10y_diff_5d": round(rng.gauss(0.0, 0.08), 5),
        }
        pred_id = log_prediction(
            conn, "xgb_xau_v1.1.0", ts, "XAU/USD", round(price, 2), round(prob, 4),
            signal, atr_14, sent, feats
        )

        ret_1d = rng.gauss(0.0005, 0.011)
        next_close = round(price * (1.0 + ret_1d), 2)
        actual_lbl = 1 if ret_1d > 0.0025 else (0 if ret_1d < -0.0025 else None)
        pos = 1 if signal == "BUY" else (-1 if signal == "SELL" else 0)
        tx_cost = 0.0003 if pos != 0 else 0.0
        pnl_net_pct = round((pos * ret_1d - tx_cost) * 100.0, 4)
        log_feedback(
            conn,
            pred_id,
            next_close,
            round(ret_1d, 6),
            actual_lbl,
            pnl_net_pct,
            (base_dt + timedelta(days=day + 1)).isoformat(),
        )
        price = next_close

    perf = summarize_live_performance(conn)
    pred_count = conn.execute("SELECT COUNT(*) FROM predictions").fetchone()[0]
    fb_count = conn.execute("SELECT COUNT(*) FROM feedback").fetchone()[0]
    assert pred_count == 30 and fb_count == 30, "SQLite logging count mismatch"

    # 2. Verify all three PSI drift bands (<0.10 OK, 0.10-0.25 WARNING, >0.25 CRITICAL)
    ref_atr = [rng.gauss(0.018, 0.004) for _ in range(756)]
    live_atr_stable = [rng.gauss(0.0181, 0.004) for _ in range(120)]

    ref_dxy = [rng.gauss(0.0, 0.010) for _ in range(756)]
    live_dxy_moderate = [rng.gauss(0.0028, 0.0102) for _ in range(120)]

    ref_10y = [rng.gauss(0.0, 0.080) for _ in range(756)]
    live_10y_severe = [rng.gauss(0.110, 0.120) for _ in range(120)]

    drift_checks = [
        ("atr_pct_14 (stable)", ref_atr, live_atr_stable, "OK"),
        ("dxy_ret_5d (moderate shift)", ref_dxy, live_dxy_moderate, "WARNING"),
        ("us10y_diff_5d (regime break)", ref_10y, live_10y_severe, "CRITICAL"),
    ]

    print("=" * 72)
    print("XAU/USD Capstone Stage 8 — SQLite Feedback & PSI Drift Smoke Test")
    print("=" * 72)
    print(f"Model Version   : xgb_xau_v1.1.0 (sha256: {artifact_sha[:12]}...)")
    print(f"SQLite Records  : {pred_count} predictions | {fb_count} feedback rows")
    print(
        f"Live Perf Join  : {perf['active_trades']} active trades | "
        f"Win Rate: {perf['win_rate_pct']}% | Cum Net PnL: {perf['cum_pnl_pct']:+.4f}%"
    )
    print("-" * 72)
    print(f"{'Feature Scenario':<32} | {'PSI':>8} | {'Status':<10} | {'Expected':<10}")
    print("-" * 72)

    for label, ref, live, expected_status in drift_checks:
        psi_val = compute_psi(ref, live, num_bins=10)
        status = classify_psi(psi_val)
        print(f"{label:<32} | {psi_val:>8.4f} | {status:<10} | {expected_status:<10}")
        assert status == expected_status, (
            f"PSI classification mismatch for {label}: got {status} (PSI={psi_val}), "
            f"expected {expected_status}"
        )

    print("-" * 72)
    print("ALL CHECKS PASSED: SQLite schema (model_versions, predictions, feedback) + PSI bands OK.")
    conn.close()


if __name__ == "__main__":
    run_smoke_test()
