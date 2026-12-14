"""Export trained XGBoost, RobustScaler, metadata, and backtest artifacts to frontend/src/data."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import joblib
from xgboost import XGBClassifier

from ml.data_loader import load_gold_macro_10y
from ml.features import FEATURE_COLS, compute_features

BACKEND_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = BACKEND_DIR / "models"
FRONTEND_DATA_DIR = BACKEND_DIR.parent / "frontend" / "src" / "data"


def main() -> None:
    FRONTEND_DATA_DIR.mkdir(parents=True, exist_ok=True)

    for fname in ("xgb_xau.json", "backtest_metrics.json", "model_meta.json"):
        shutil.copy2(MODELS_DIR / fname, FRONTEND_DATA_DIR / fname)

    scaler = joblib.load(MODELS_DIR / "scaler.joblib")
    scaler_json = {
        "features": FEATURE_COLS,
        "center": [float(x) for x in scaler.center_],
        "scale": [float(x) for x in scaler.scale_],
    }
    (FRONTEND_DATA_DIR / "scaler.json").write_text(
        json.dumps(scaler_json, indent=2), encoding="utf-8"
    )

    raw_xgb = json.loads((FRONTEND_DATA_DIR / "xgb_xau.json").read_text(encoding="utf-8"))
    lmp = raw_xgb["learner"]["learner_model_param"]
    trees = raw_xgb["learner"]["gradient_booster"]["model"]["trees"]
    t0 = trees[0]
    print("base_score:", lmp.get("base_score"), "| num_trees:", len(trees))
    print("tree0 keys:", list(t0.keys()))
    print(
        "tree0 sample:",
        {
            k: t0[k][:5] if isinstance(t0[k], list) else t0[k]
            for k in (
                "left_children",
                "right_children",
                "split_indices",
                "split_conditions",
                "default_left",
                "base_weights",
            )
            if k in t0
        },
    )

    # Verification reference vectors (last 3 rows of 10y data)
    df = load_gold_macro_10y(use_cache=True)
    feat = compute_features(df).dropna(subset=FEATURE_COLS)
    model = XGBClassifier()
    model.load_model(str(MODELS_DIR / "xgb_xau.json"))
    tail = feat.iloc[-3:]
    probs = model.predict_proba(scaler.transform(tail[FEATURE_COLS].values))[:, 1]
    for (idx, row), p in zip(tail.iterrows(), probs):
        print(
            f"VERIFY {idx.strftime('%Y-%m-%d')} prob={p:.8f} "
            f"atr14={row['atr_14']:.6f} rsi14={row['rsi_14']:.6f}"
        )


if __name__ == "__main__":
    main()
