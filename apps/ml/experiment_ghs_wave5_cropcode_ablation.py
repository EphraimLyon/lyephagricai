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
OUT = Path("apps/ml/models/ghs_wave5/cropcode_ablation")
OUT.mkdir(parents=True, exist_ok=True)

TARGET = "yield_kg_ha"
NUMERIC = ["selected_plot_area_ha", "s11fq3"]
CATEGORICAL = ["cropcode", "zone", "s11fq4"]


def make_model(include_cropcode, log_target=False):
    categorical = ["zone", "s11fq4"]
    if include_cropcode:
        categorical.insert(0, "cropcode")

    features = NUMERIC + categorical

    prep = ColumnTransformer([
        ("num", SimpleImputer(strategy="median"), NUMERIC),
        ("cat", Pipeline([
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("encoder", OneHotEncoder(handle_unknown="ignore")),
        ]), categorical),
    ])

    forest = Pipeline([
        ("prep", prep),
        ("model", RandomForestRegressor(
            n_estimators=500,
            min_samples_leaf=2,
            random_state=42,
            n_jobs=-1,
        )),
    ])

    if log_target:
        forest = TransformedTargetRegressor(
            regressor=forest,
            func=np.log1p,
            inverse_func=np.expm1,
        )

    return forest, features


def main():
    df = pd.read_csv(SOURCE, low_memory=False)

    eligible = df["primary_yield_eligible"].astype(str).str.lower().isin(
        ["true", "1", "1.0", "yes"]
    )
    df = df.loc[eligible].copy()
    df[TARGET] = pd.to_numeric(df[TARGET], errors="coerce")
    df = df.dropna(subset=[TARGET, "cropcode"])
    df = df[df[TARGET] > 0].copy()

    y = df[TARGET].to_numpy(dtype=float)
    groups = df["cropcode"].astype(str)
    cv = LeaveOneGroupOut()

    configurations = [
        ("RF_cropcode", True, False),
        ("RF_no_cropcode", False, False),
        ("RF_log_cropcode", True, True),
        ("RF_log_no_cropcode", False, True),
    ]

    predictions = []
    summaries = []

    print(f"Observations: {len(df)}")
    print(f"Crop groups: {groups.nunique()}")
    print("Validation: Leave-One-Crop-Out")

    for name, include_cropcode, log_target in configurations:
        model, features = make_model(include_cropcode, log_target)
        print(f"\nValidating {name}...")

        pred = cross_val_predict(
            model,
            df[features],
            y,
            cv=cv,
            groups=groups,
            n_jobs=1,
        )

        error = pred - y
        relative = np.abs(error) / np.maximum(np.abs(y), 1e-9)

        summaries.append({
            "model": name,
            "cropcode_included": include_cropcode,
            "log_target": log_target,
            "n": len(y),
            "mae_kg_ha": mean_absolute_error(y, pred),
            "rmse_kg_ha": np.sqrt(mean_squared_error(y, pred)),
            "r2": r2_score(y, pred),
            "mean_error_kg_ha": np.mean(error),
            "within_25_percent": np.mean(relative <= 0.25),
            "within_50_percent": np.mean(relative <= 0.50),
        })

        predictions.append(pd.DataFrame({
            "model": name,
            "cropcode": groups.to_numpy(),
            "actual_yield_kg_ha": y,
            "predicted_yield_kg_ha": pred,
            "absolute_error_kg_ha": np.abs(error),
        }))

    summary = pd.DataFrame(summaries).sort_values("mae_kg_ha")
    detail = pd.concat(predictions, ignore_index=True)

    summary.to_csv(OUT / "cropcode_ablation_comparison.csv", index=False)
    detail.to_csv(OUT / "cropcode_ablation_predictions.csv", index=False)

    by_crop = (
        detail.groupby(["model", "cropcode"])
        .agg(
            n=("actual_yield_kg_ha", "size"),
            mae_kg_ha=("absolute_error_kg_ha", "mean"),
        )
        .reset_index()
    )
    by_crop.to_csv(OUT / "cropcode_ablation_by_crop.csv", index=False)

    print("\nCROPCODE ABLATION RESULTS")
    print(summary.to_string(index=False))
    print(f"\nSaved to {OUT}")


if __name__ == "__main__":
    main()
