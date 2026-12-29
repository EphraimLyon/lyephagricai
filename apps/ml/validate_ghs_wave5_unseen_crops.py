from pathlib import Path

import numpy as np
import pandas as pd

from sklearn.compose import ColumnTransformer, TransformedTargetRegressor
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import LeaveOneGroupOut, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

SOURCE = Path("apps/ml/data/processed/field_crop_preprocessed.csv")
OUT = Path("apps/ml/models/ghs_wave5/unseen_crop_validation")
OUT.mkdir(parents=True, exist_ok=True)

TARGET = "yield_kg_ha"
NUMERIC = ["selected_plot_area_ha", "s11fq3"]
CATEGORICAL = ["cropcode", "zone", "s11fq4"]
FEATURES = NUMERIC + CATEGORICAL


def pipeline(model):
    prep = ColumnTransformer([
        ("num", SimpleImputer(strategy="median"), NUMERIC),
        ("cat", Pipeline([
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("encoder", OneHotEncoder(handle_unknown="ignore")),
        ]), CATEGORICAL),
    ])
    return Pipeline([("prep", prep), ("model", model)])


def metrics(y, p):
    error = p - y
    relative = np.abs(error) / np.maximum(np.abs(y), 1e-9)
    return {
        "n": len(y),
        "mae_kg_ha": mean_absolute_error(y, p),
        "rmse_kg_ha": np.sqrt(mean_squared_error(y, p)),
        "r2": r2_score(y, p),
        "mean_error_kg_ha": np.mean(error),
        "within_25_percent": np.mean(relative <= 0.25),
        "within_50_percent": np.mean(relative <= 0.50),
    }


def main():
    df = pd.read_csv(SOURCE, low_memory=False)
    eligible = df["primary_yield_eligible"].astype(str).str.lower().isin(
        ["true", "1", "1.0", "yes"]
    )
    df = df.loc[eligible].copy()
    df[TARGET] = pd.to_numeric(df[TARGET], errors="coerce")
    df = df.dropna(subset=[TARGET, "cropcode"])
    df = df[df[TARGET] > 0].copy()

    X = df[FEATURES]
    y = df[TARGET].astype(float)
    groups = df["cropcode"].astype(str)

    group_counts = groups.value_counts().rename_axis(
        "cropcode"
    ).reset_index(name="observations")
    group_counts.to_csv(OUT / "crop_group_counts.csv", index=False)

    if groups.nunique() < 2:
        raise ValueError("At least two crop types are required.")

    cv = LeaveOneGroupOut()

    rf2 = pipeline(RandomForestRegressor(
        n_estimators=500, min_samples_leaf=2,
        random_state=42, n_jobs=-1
    ))
    rf4 = pipeline(RandomForestRegressor(
        n_estimators=500, min_samples_leaf=4,
        random_state=42, n_jobs=-1
    ))
    log_rf = TransformedTargetRegressor(
        regressor=rf2,
        func=np.log1p,
        inverse_func=np.expm1,
    )

    models = {
        "RF_leaf_2": rf2,
        "RF_leaf_4": rf4,
        "RF_log_target": log_rf,
        "MedianBaseline": DummyRegressor(strategy="median"),
    }

    predictions = []
    summary = []

    print(f"Observations: {len(df)}")
    print(f"Distinct crop types: {groups.nunique()}")
    print("\nCrop group sizes:")
    print(group_counts.to_string(index=False))

    for name, model in models.items():
        print(f"\nValidating {name}...")
        pred = cross_val_predict(
            model, X, y, cv=cv, groups=groups, n_jobs=1
        )

        result = metrics(y.to_numpy(), pred)
        result["model"] = name
        summary.append(result)

        predictions.append(pd.DataFrame({
            "model": name,
            "cropcode": groups.to_numpy(),
            "actual_yield_kg_ha": y.to_numpy(),
            "predicted_yield_kg_ha": pred,
            "error_kg_ha": pred - y.to_numpy(),
            "absolute_error_kg_ha": np.abs(pred - y.to_numpy()),
        }))

    summary_df = pd.DataFrame(summary).sort_values("mae_kg_ha")
    pred_df = pd.concat(predictions, ignore_index=True)

    summary_df.to_csv(OUT / "unseen_crop_model_comparison.csv", index=False)
    pred_df.to_csv(OUT / "unseen_crop_predictions.csv", index=False)

    crop_results = (
        pred_df.groupby(["model", "cropcode"])
        .agg(
            n=("actual_yield_kg_ha", "size"),
            mae_kg_ha=("absolute_error_kg_ha", "mean"),
            mean_actual_yield=("actual_yield_kg_ha", "mean"),
            mean_prediction=("predicted_yield_kg_ha", "mean"),
        )
        .reset_index()
    )
    crop_results.to_csv(OUT / "unseen_crop_performance_by_crop.csv", index=False)

    print("\nUNSEEN-CROP MODEL COMPARISON")
    print(summary_df.to_string(index=False))
    print(f"\nSaved results to {OUT}")


if __name__ == "__main__":
    main()
