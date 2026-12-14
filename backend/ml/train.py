"""Leak-free walk-forward XGBoost training and final production artifact serialization."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.preprocessing import RobustScaler
from xgboost import XGBClassifier

from ml.data_loader import load_gold_macro_10y
from ml.features import FEATURE_COLS, add_training_target, compute_features

BACKEND_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = BACKEND_DIR / "models"

MIN_TRAIN_DAYS = 504
EMBARGO_DAYS = 2
TEST_DAYS = 63
FINAL_TRAIN_DAYS = 756


def build_xgb_model() -> XGBClassifier:
    """Create XGBClassifier with exact Master Specification hyperparameters."""
    return XGBClassifier(
        n_estimators=250,
        max_depth=3,
        learning_rate=0.03,
        subsample=0.8,
        colsample_bytree=0.8,
        reg_alpha=1.0,
        reg_lambda=5.0,
        random_state=42,
        eval_metric="logloss",
    )


def prepare_dataset(use_cache: bool = True) -> pd.DataFrame:
    """Load 10y data, compute stationary features, and add next-day return/target."""
    raw = load_gold_macro_10y(use_cache=use_cache)
    feat = compute_features(raw)
    feat = add_training_target(feat, threshold=0.0025)
    # Drop rows with NaN in features or next_ret (last row has no next_ret)
    feat = feat.dropna(subset=FEATURE_COLS + ["next_ret"]).copy()
    return feat


def generate_walk_forward_oos(df: pd.DataFrame) -> pd.DataFrame:
    """Run expanding-window walk-forward validation with 2-day embargo gap.

    Returns a DataFrame of out-of-sample predictions across all test folds.
    """
    n = len(df)
    oos_frames: list[pd.DataFrame] = []

    train_end = MIN_TRAIN_DAYS
    fold_idx = 0

    while train_end + EMBARGO_DAYS + TEST_DAYS <= n:
        test_start = train_end + EMBARGO_DAYS
        test_end = min(test_start + TEST_DAYS, n)

        train_slice = df.iloc[:train_end]
        test_slice = df.iloc[test_start:test_end]

        # Drop flat noise rows ONLY from training fold
        train_valid = train_slice.dropna(subset=["target"])

        if len(train_valid) >= 100 and train_valid["target"].nunique() == 2:
            scaler = RobustScaler()
            X_train = scaler.fit_transform(train_valid[FEATURE_COLS].values)
            y_train = train_valid["target"].astype(int).values

            X_test = scaler.transform(test_slice[FEATURE_COLS].values)

            model = build_xgb_model()
            model.fit(X_train, y_train)

            probs = model.predict_proba(X_test)[:, 1]

            fold_df = pd.DataFrame(
                {
                    "Date": test_slice.index,
                    "Close": test_slice["Close"].values,
                    "next_ret": test_slice["next_ret"].values,
                    "prob_bullish": probs,
                    "fold": fold_idx,
                }
            )
            oos_frames.append(fold_df)
            fold_idx += 1

        train_end += TEST_DAYS

    if not oos_frames:
        raise RuntimeError("No walk-forward folds were generated; check dataset length.")

    oos_df = pd.concat(oos_frames, ignore_index=True)
    oos_df["Date"] = pd.to_datetime(oos_df["Date"])
    return oos_df.sort_values("Date").reset_index(drop=True)


def train_final_production_model(df: pd.DataFrame) -> dict:
    """Fit final RobustScaler + XGBClassifier on most recent 756 trading days and save."""
    MODELS_DIR.mkdir(parents=True, exist_ok=True)

    recent = df.iloc[-FINAL_TRAIN_DAYS:] if len(df) > FINAL_TRAIN_DAYS else df
    recent_valid = recent.dropna(subset=["target"])

    scaler = RobustScaler()
    X_train = scaler.fit_transform(recent_valid[FEATURE_COLS].values)
    y_train = recent_valid["target"].astype(int).values

    model = build_xgb_model()
    model.fit(X_train, y_train)

    model_path = MODELS_DIR / "xgb_xau.json"
    scaler_path = MODELS_DIR / "scaler.joblib"
    meta_path = MODELS_DIR / "model_meta.json"

    model.save_model(str(model_path))
    joblib.dump(scaler, scaler_path)

    importances = model.feature_importances_.tolist()
    feat_imp = sorted(
        [
            {"feature": name, "importance": round(float(imp), 6)}
            for name, imp in zip(FEATURE_COLS, importances)
        ],
        key=lambda x: x["importance"],
        reverse=True,
    )

    meta = {
        "model_type": "XGBClassifier",
        "features": FEATURE_COLS,
        "feature_importances": feat_imp,
        "train_window_days": int(len(recent)),
        "train_samples_non_neutral": int(len(recent_valid)),
        "train_start_date": str(recent.index.min().date()),
        "train_end_date": str(recent.index.max().date()),
        "positive_class_ratio": round(float(np.mean(y_train)), 4),
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
    }
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return meta


def main() -> None:
    df = prepare_dataset(use_cache=True)
    print(f"Prepared dataset: {len(df)} rows ({df.index.min().date()} -> {df.index.max().date()})")
    meta = train_final_production_model(df)
    print(f"Saved production model artifacts to {MODELS_DIR}")
    print("Top 5 features:", meta["feature_importances"][:5])


if __name__ == "__main__":
    main()
