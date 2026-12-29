from pathlib import Path
import json

import joblib
import numpy as np
import pandas as pd

from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import ExtraTreesRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import LeaveOneGroupOut, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler


SOURCE = Path("apps/ml/data/processed/field_crop_preprocessed.csv")
OUTPUT = Path("apps/ml/models/ghs_wave5/grouped_validation")

TARGET = "yield_kg_ha"
ELIGIBILITY = "primary_yield_eligible"

NUMERIC = [
    "selected_plot_area_ha",
    "s11fq3",
]

CATEGORICAL = [
    "cropcode",
    "zone",
    "s11fq4",
]

GROUP_KEYS = [
    "zone", "state", "lga", "sector", "ea", "hhid"
]


def make_encoder():
    try:
        return OneHotEncoder(handle_unknown="ignore", sparse_output=True)
    except TypeError:
        return OneHotEncoder(handle_unknown="ignore", sparse=True)


def make_pipeline(model, scale_numeric=False):
    numeric_steps = [
        ("imputer", SimpleImputer(strategy="median"))
    ]

    if scale_numeric:
        numeric_steps.append(("scaler", StandardScaler()))

    numeric_pipeline = Pipeline(numeric_steps)

    categorical_pipeline = Pipeline([
        ("imputer", SimpleImputer(strategy="most_frequent")),
        ("encoder", make_encoder()),
    ])

    preprocessing = ColumnTransformer([
        ("numeric", numeric_pipeline, NUMERIC),
        ("categorical", categorical_pipeline, CATEGORICAL),
    ])

    return Pipeline([
        ("preprocessing", preprocessing),
        ("model", model),
    ])


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)

    if not SOURCE.exists():
        raise FileNotFoundError(f"Dataset not found: {SOURCE}")

    df = pd.read_csv(SOURCE, low_memory=False)

    required = (
        [TARGET, ELIGIBILITY]
        + NUMERIC
        + CATEGORICAL
        + GROUP_KEYS
    )

    missing = [c for c in required if c not in df.columns]

    if missing:
        raise ValueError(f"Missing columns: {missing}")

    eligible = (
        df[ELIGIBILITY]
        .astype(str)
        .str.strip()
        .str.lower()
        .isin(["true", "1"])
    )

    df[TARGET] = pd.to_numeric(df[TARGET], errors="coerce")

    data = df.loc[
        eligible & df[TARGET].notna() & (df[TARGET] > 0)
    ].copy()

    if data.empty:
        raise ValueError("No eligible positive yield records found.")

    for column in NUMERIC:
        data[column] = pd.to_numeric(
            data[column], errors="coerce"
        )

    for column in CATEGORICAL:
        data[column] = data[column].astype("string")

    if data[GROUP_KEYS].isna().any().any():
        raise ValueError(
            "Missing household identifiers. Grouped validation stopped."
        )

    groups = data[GROUP_KEYS].astype(str).agg("|".join, axis=1)

    X = data[NUMERIC + CATEGORICAL]
    y = data[TARGET].astype(float)

    if groups.nunique() < 2:
        raise ValueError("At least two household groups are required.")

    cv = LeaveOneGroupOut()

    models = {
        "RandomForest": make_pipeline(
            RandomForestRegressor(
                n_estimators=500,
                min_samples_leaf=2,
                random_state=42,
                n_jobs=-1,
            )
        ),
        "ExtraTrees": make_pipeline(
            ExtraTreesRegressor(
                n_estimators=500,
                min_samples_leaf=2,
                random_state=42,
                n_jobs=-1,
            )
        ),
        "Ridge": make_pipeline(
            Ridge(alpha=10.0),
            scale_numeric=True,
        ),
    }

    predictions = pd.DataFrame({
        "actual_yield_kg_ha": y.to_numpy(),
        "household_group": groups.to_numpy(),
    })

    results = []

    print(f"Eligible observations: {len(data)}")
    print(f"Distinct households: {groups.nunique()}")
    print("Validation: Leave-One-Household-Out")
    print("Preprocessing: fitted inside each training fold\n")

    for name, pipeline in models.items():
        print(f"Validating {name}...", flush=True)

        predicted = cross_val_predict(
            pipeline,
            X,
            y,
            cv=cv,
            groups=groups,
            n_jobs=-1,
        )

        predictions[f"{name}_prediction"] = predicted

        results.append({
            "model": name,
            "mae_kg_ha": float(mean_absolute_error(y, predicted)),
            "rmse_kg_ha": float(
                np.sqrt(mean_squared_error(y, predicted))
            ),
            "r2": float(r2_score(y, predicted)),
        })

        pipeline.fit(X, y)

        joblib.dump(
            pipeline,
            OUTPUT / f"{name.lower()}_grouped_candidate.joblib",
        )

    baseline_predictions = cross_val_predict(
        DummyRegressor(strategy="median"),
        X,
        y,
        cv=cv,
        groups=groups,
        n_jobs=-1,
    )

    predictions["MedianBaseline_prediction"] = baseline_predictions

    results.append({
        "model": "MedianBaseline",
        "mae_kg_ha": float(
            mean_absolute_error(y, baseline_predictions)
        ),
        "rmse_kg_ha": float(
            np.sqrt(mean_squared_error(y, baseline_predictions))
        ),
        "r2": float(r2_score(y, baseline_predictions)),
    })

    results_df = (
        pd.DataFrame(results)
        .sort_values("mae_kg_ha")
        .reset_index(drop=True)
    )

    results_df.to_csv(
        OUTPUT / "household_grouped_model_comparison.csv",
        index=False,
    )

    predictions.to_csv(
        OUTPUT / "household_grouped_predictions.csv",
        index=False,
    )

    report = {
        "dataset": str(SOURCE),
        "target": TARGET,
        "eligibility_column": ELIGIBILITY,
        "observations": int(len(data)),
        "household_groups": int(groups.nunique()),
        "validation": "LeaveOneGroupOut",
        "grouping_keys": GROUP_KEYS,
        "numeric_features": NUMERIC,
        "categorical_features": CATEGORICAL,
        "fold_specific_preprocessing": True,
        "results": results,
        "limitation": (
            "Exploratory validation on a small eligible sample. "
            "Results do not establish nationwide generalisation."
        ),
    }

    with open(
        OUTPUT / "household_grouped_validation_report.json", "w"
    ) as f:
        json.dump(report, f, indent=2)

    print("\nHOUSEHOLD-GROUPED RESULTS")
    print(results_df.to_string(index=False))
    print(f"\nOutputs saved to: {OUTPUT}")


if __name__ == "__main__":
    main()
