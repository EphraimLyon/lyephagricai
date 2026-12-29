from pathlib import Path
import json

import joblib
import numpy as np
import pandas as pd

from sklearn.dummy import DummyRegressor
from sklearn.ensemble import (
    ExtraTreesRegressor,
    HistGradientBoostingRegressor,
    RandomForestRegressor,
)
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import LeaveOneOut, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler


BASE = Path("apps/ml/data/processed/model_matrices")
OUTPUT = Path("apps/ml/models/ghs_wave5/comparison")
OUTPUT.mkdir(parents=True, exist_ok=True)

X = pd.read_csv(BASE / "field_crop_X.csv")
y = pd.read_csv(BASE / "field_crop_y.csv")["yield_kg_ha"]
ids = pd.read_csv(BASE / "field_crop_record_ids.csv")

if len(X) != len(y) or len(X) != len(ids):
    raise ValueError("Feature, target and identifier row counts differ.")

X = X.apply(pd.to_numeric, errors="coerce")

if X.isna().any().any() or not np.isfinite(X.to_numpy()).all():
    raise ValueError("Predictors contain missing or infinite values.")

if y.isna().any() or (y <= 0).any() or not np.isfinite(y.to_numpy()).all():
    raise ValueError("Target contains invalid values.")

models = {
    "Ridge": Pipeline([
        ("scaler", StandardScaler()),
        ("model", Ridge(alpha=10.0)),
    ]),
    "RandomForest": RandomForestRegressor(
        n_estimators=300,
        max_features=0.8,
        min_samples_leaf=3,
        random_state=42,
        n_jobs=-1,
    ),
    "ExtraTrees": ExtraTreesRegressor(
        n_estimators=300,
        max_features=0.8,
        min_samples_leaf=3,
        random_state=42,
        n_jobs=-1,
    ),
    "HistGradientBoosting": HistGradientBoostingRegressor(
        max_iter=100,
        learning_rate=0.05,
        max_leaf_nodes=7,
        l2_regularization=5.0,
        random_state=42,
    ),
    "MedianBaseline": DummyRegressor(strategy="median"),
}

cv = LeaveOneOut()
results = []
prediction_data = ids.copy()
prediction_data["actual_yield_kg_ha"] = y.to_numpy()

for name, model in models.items():
    print(f"\nEvaluating {name}...", flush=True)

    predictions = cross_val_predict(model, X, y, cv=cv)

    metrics = {
        "model": name,
        "mae": float(mean_absolute_error(y, predictions)),
        "rmse": float(np.sqrt(mean_squared_error(y, predictions))),
        "r2": float(r2_score(y, predictions)),
    }
    results.append(metrics)

    prediction_data[f"{name}_prediction"] = predictions
    prediction_data[f"{name}_absolute_error"] = np.abs(y - predictions)

    if name != "MedianBaseline":
        model.fit(X, y)
        joblib.dump(model, OUTPUT / f"{name.lower()}_model.joblib")

    print(
        f"MAE={metrics['mae']:.3f} | "
        f"RMSE={metrics['rmse']:.3f} | "
        f"R2={metrics['r2']:.4f}",
        flush=True,
    )

results.sort(key=lambda item: item["mae"])

report = {
    "project": "LyephAgricAI",
    "dataset": "GHS Wave 5 field crops",
    "observations": len(X),
    "predictor_count": X.shape[1],
    "validation": "Leave-One-Out Cross-Validation",
    "target": "yield_kg_ha",
    "target_unit": "kg_per_hectare",
    "models": results,
    "ranking_metric": "MAE",
    "interpretation": (
        "Exploratory comparison only. Small sample size prevents "
        "reliable production model selection."
    ),
    "preprocessing_limitation": (
        "The input matrix was imputed before cross-validation. "
        "A subsequent leakage-safe training pipeline must fit "
        "imputation and encoding within each fold."
    ),
}

prediction_data.to_csv(
    OUTPUT / "loocv_model_predictions.csv",
    index=False,
)

(OUTPUT / "model_comparison.json").write_text(
    json.dumps(report, indent=2)
)

print("\nMODEL COMPARISON RANKING")
for position, result in enumerate(results, start=1):
    print(
        f"{position}. {result['model']}: "
        f"MAE={result['mae']:.3f}, "
        f"RMSE={result['rmse']:.3f}, "
        f"R2={result['r2']:.4f}"
    )

print("\nSaved outputs:", OUTPUT)
