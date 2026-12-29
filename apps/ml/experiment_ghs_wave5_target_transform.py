from pathlib import Path
import json

import joblib
import numpy as np
import pandas as pd

from sklearn.compose import ColumnTransformer, TransformedTargetRegressor
from sklearn.ensemble import ExtraTreesRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import LeaveOneGroupOut, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder
from sklearn.dummy import DummyRegressor


SOURCE = Path("apps/ml/data/processed/field_crop_preprocessed.csv")
OUTPUT = Path("apps/ml/models/ghs_wave5/target_transform_experiment")
OUTPUT.mkdir(parents=True, exist_ok=True)

TARGET = "yield_kg_ha"
ELIGIBILITY = "primary_yield_eligible"

NUMERIC = ["selected_plot_area_ha", "s11fq3"]
CATEGORICAL = ["cropcode", "zone", "s11fq4"]
GROUP_COLUMNS = ["zone", "state", "lga", "sector", "ea", "hhid"]


def make_preprocessor():
    numeric_pipeline = Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
    ])

    categorical_pipeline = Pipeline([
        ("imputer", SimpleImputer(strategy="most_frequent")),
        ("encoder", OneHotEncoder(handle_unknown="ignore")),
    ])

    return ColumnTransformer([
        ("numeric", numeric_pipeline, NUMERIC),
        ("categorical", categorical_pipeline, CATEGORICAL),
    ])


def make_pipeline(model):
    return Pipeline([
        ("preprocess", make_preprocessor()),
        ("model", model),
    ])


def calculate_metrics(actual, predicted):
    actual = np.asarray(actual, dtype=float)
    predicted = np.asarray(predicted, dtype=float)
    errors = predicted - actual
    absolute_errors = np.abs(errors)
    relative_errors = absolute_errors / np.maximum(np.abs(actual), 1e-9)

    return {
        "n": int(len(actual)),
        "mae_kg_ha": float(mean_absolute_error(actual, predicted)),
        "rmse_kg_ha": float(np.sqrt(mean_squared_error(actual, predicted))),
        "r2": float(r2_score(actual, predicted)),
        "mean_error_kg_ha": float(np.mean(errors)),
        "median_absolute_error_kg_ha": float(np.median(absolute_errors)),
        "within_25_percent": float(np.mean(relative_errors <= 0.25)),
        "within_50_percent": float(np.mean(relative_errors <= 0.50)),
    }


def main():
    df = pd.read_csv(SOURCE, low_memory=False)

    eligible = (
        df[ELIGIBILITY].astype(str).str.strip().str.lower()
        .isin(["true", "1", "1.0", "yes"])
    )
    df = df.loc[eligible].copy()
    df[TARGET] = pd.to_numeric(df[TARGET], errors="coerce")
    df = df.loc[df[TARGET].notna() & (df[TARGET] > 0)].copy()

    required = NUMERIC + CATEGORICAL + GROUP_COLUMNS + [TARGET]
    missing = [column for column in required if column not in df.columns]
    if missing:
        raise ValueError(f"Missing required columns: {missing}")

    X = df[NUMERIC + CATEGORICAL].copy()
    y = df[TARGET].astype(float)
    groups = df[GROUP_COLUMNS].astype(str).agg("|".join, axis=1)

    if groups.nunique() < 2:
        raise ValueError("Grouped validation requires at least two households.")

    cv = LeaveOneGroupOut()

    models = {
        "RF_leaf_2": make_pipeline(
            RandomForestRegressor(
                n_estimators=500,
                min_samples_leaf=2,
                random_state=42,
                n_jobs=-1,
            )
        ),
        "RF_leaf_4": make_pipeline(
            RandomForestRegressor(
                n_estimators=500,
                min_samples_leaf=4,
                random_state=42,
                n_jobs=-1,
            )
        ),
        "RF_leaf_6": make_pipeline(
            RandomForestRegressor(
                n_estimators=500,
                min_samples_leaf=6,
                random_state=42,
                n_jobs=-1,
            )
        ),
        "RF_log_target": TransformedTargetRegressor(
            regressor=make_pipeline(
                RandomForestRegressor(
                    n_estimators=500,
                    min_samples_leaf=2,
                    random_state=42,
                    n_jobs=-1,
                )
            ),
            func=np.log1p,
            inverse_func=np.expm1,
        ),
        "ExtraTrees_leaf_2": make_pipeline(
            ExtraTreesRegressor(
                n_estimators=500,
                min_samples_leaf=2,
                random_state=42,
                n_jobs=-1,
            )
        ),
        "MedianBaseline": DummyRegressor(strategy="median"),
    }

    prediction_frames = []
    metric_rows = []

    print(f"Eligible observations: {len(df)}")
    print(f"Distinct households: {groups.nunique()}")
    print("Validation: Leave-One-Household-Out")
    print("Starting model comparisons...")

    for name, estimator in models.items():
        print(f"Training and validating: {name}")

        predictions = cross_val_predict(
            estimator,
            X,
            y,
            cv=cv,
            groups=groups,
            n_jobs=1,
            method="predict",
        )

        metrics = calculate_metrics(y, predictions)
        metrics["model"] = name
        metric_rows.append(metrics)

        prediction_frames.append(pd.DataFrame({
            "model": name,
            "actual_yield_kg_ha": y.to_numpy(),
            "predicted_yield_kg_ha": predictions,
            "prediction_error_kg_ha": predictions - y.to_numpy(),
            "absolute_error_kg_ha": np.abs(predictions - y.to_numpy()),
            "household_group": groups.to_numpy(),
        }))

        # Fit a final candidate on all eligible observations.
        estimator.fit(X, y)
        joblib.dump(estimator, OUTPUT / f"{name}.joblib")

    metrics_df = pd.DataFrame(metric_rows).sort_values("mae_kg_ha")
    predictions_df = pd.concat(prediction_frames, ignore_index=True)

    metrics_df.to_csv(OUTPUT / "target_transform_model_comparison.csv", index=False)
    predictions_df.to_csv(OUTPUT / "target_transform_predictions.csv", index=False)

    report = {
        "source": str(SOURCE),
        "target": TARGET,
        "eligible_observations": int(len(df)),
        "distinct_households": int(groups.nunique()),
        "validation": "Leave-One-Household-Out",
        "fold_specific_preprocessing": True,
        "target_transform": "log1p during fitting; expm1 for predictions",
        "metrics": metric_rows,
        "selection_note": (
            "Experimental candidates only. Select using grouped validation "
            "and assess generalisation before production deployment."
        ),
    }

    with open(OUTPUT / "target_transform_experiment_report.json", "w") as file:
        json.dump(report, file, indent=2)

    print("\nMODEL COMPARISON — original kg/ha scale")
    print(metrics_df.to_string(index=False))
    print(f"\nOutputs saved to: {OUTPUT}")


if __name__ == "__main__":
    main()
