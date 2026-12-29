from pathlib import Path
import json

import joblib
import numpy as np
import pandas as pd

from sklearn.dummy import DummyRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import LeaveOneOut, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler


BASE = Path("apps/ml/data/processed/model_matrices")
MODEL_DIR = Path("apps/ml/models/ghs_wave5")
MODEL_DIR.mkdir(parents=True, exist_ok=True)

X_FILE = BASE / "field_crop_X.csv"
Y_FILE = BASE / "field_crop_y.csv"
ID_FILE = BASE / "field_crop_record_ids.csv"

OUTPUT_PREDICTIONS = MODEL_DIR / "field_crop_loocv_predictions.csv"
OUTPUT_METRICS = MODEL_DIR / "field_crop_evaluation.json"
OUTPUT_MODEL = MODEL_DIR / "field_crop_ridge_model.joblib"


def regression_metrics(actual, predicted):
    return {
        "mae": float(mean_absolute_error(actual, predicted)),
        "rmse": float(np.sqrt(mean_squared_error(actual, predicted))),
        "r2": float(r2_score(actual, predicted)),
    }


def main():
    for path in [X_FILE, Y_FILE, ID_FILE]:
        if not path.exists():
            raise FileNotFoundError(f"Required input missing: {path}")

    X = pd.read_csv(X_FILE, low_memory=False)
    y = pd.read_csv(Y_FILE)["yield_kg_ha"]
    record_ids = pd.read_csv(ID_FILE, low_memory=False)

    if len(X) != len(y) or len(X) != len(record_ids):
        raise ValueError("X, y and record IDs have different row counts.")

    if len(X) < 20:
        raise ValueError("Too few observations for this modelling run.")

    if y.isna().any() or (y <= 0).any():
        raise ValueError("Target contains missing or non-positive values.")

    X = X.apply(pd.to_numeric, errors="coerce")

    if X.isna().any().any():
        raise ValueError("Predictor matrix contains missing or non-numeric values.")

    if not np.isfinite(X.to_numpy(dtype=float)).all():
        raise ValueError("Predictor matrix contains infinite values.")

    if not np.isfinite(y.to_numpy(dtype=float)).all():
        raise ValueError("Target contains infinite values.")

    # Fixed regularisation: avoid tuning hyperparameters on this small dataset.
    ridge = Pipeline([
        ("scaler", StandardScaler()),
        ("regressor", Ridge(alpha=10.0)),
    ])

    baseline = DummyRegressor(strategy="median")
    cv = LeaveOneOut()

    print("Observations:", len(X))
    print("Predictors:", X.shape[1])
    print("Validation: Leave-One-Out Cross-Validation")
    print("Model: Ridge Regression (alpha=10)")

    ridge_predictions = cross_val_predict(ridge, X, y, cv=cv)
    baseline_predictions = cross_val_predict(baseline, X, y, cv=cv)

    ridge_metrics = regression_metrics(y, ridge_predictions)
    baseline_metrics = regression_metrics(y, baseline_predictions)

    predictions = record_ids.copy()
    predictions["actual_yield_kg_ha"] = y
    predictions["ridge_predicted_yield_kg_ha"] = ridge_predictions
    predictions["median_baseline_predicted_yield_kg_ha"] = baseline_predictions
    predictions["ridge_absolute_error"] = np.abs(y - ridge_predictions)

    predictions.to_csv(OUTPUT_PREDICTIONS, index=False)

    # Fit final model on all available eligible observations.
    ridge.fit(X, y)
    joblib.dump(ridge, OUTPUT_MODEL)

    results = {
        "project": "LyephAgricAI",
        "dataset": "GHS Wave 5 field crops",
        "observations": int(len(X)),
        "predictor_count": int(X.shape[1]),
        "target": "yield_kg_ha",
        "target_unit": "kg_per_hectare",
        "validation": "Leave-One-Out Cross-Validation",
        "model": "StandardScaler + Ridge Regression",
        "ridge_alpha": 10.0,
        "results": {
            "ridge_regression": ridge_metrics,
            "median_baseline": baseline_metrics,
        },
        "limitations": [
            "Small sample size; results are exploratory.",
            "The model is not production-ready.",
            "Permanent crops were not modelled.",
            "Feature imputation was performed during earlier matrix preparation; "
            "a future training pipeline should fit imputation within each fold.",
        ],
        "outputs": {
            "predictions": str(OUTPUT_PREDICTIONS),
            "model": str(OUTPUT_MODEL),
        },
    }

    OUTPUT_METRICS.write_text(json.dumps(results, indent=2))

    print("\nRIDGE REGRESSION")
    for key, value in ridge_metrics.items():
        print(f"{key.upper()}: {value:.4f}")

    print("\nMEDIAN BASELINE")
    for key, value in baseline_metrics.items():
        print(f"{key.upper()}: {value:.4f}")

    print("\nSaved model:", OUTPUT_MODEL)
    print("Saved predictions:", OUTPUT_PREDICTIONS)
    print("Saved evaluation:", OUTPUT_METRICS)


if __name__ == "__main__":
    main()
