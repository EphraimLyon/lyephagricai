from pathlib import Path
import json

import pandas as pd


BASE = Path("apps/ml/data/processed")
OUTPUT = BASE / "model_matrices"
OUTPUT.mkdir(parents=True, exist_ok=True)

ID_COLUMNS = [
    "zone", "state", "lga", "sector",
    "ea", "hhid", "plotid", "cropcode",
]

DATASETS = {
    "field_crop": {
        "file": "field_crop_preprocessed.csv",
        "numeric": [
            "selected_plot_area_ha",
            "crop_area_ha",
            "s11fq3",
            "s11fq5a",
        ],
        "categorical": [
            "cropcode",
            "zone",
            "s11fq4",
            "s11fq5b",
            "s11fq5c",
        ],
    },
    "permanent_crop": {
        "file": "permanent_crop_preprocessed.csv",
        "numeric": [
            "selected_plot_area_ha",
            "crop_area_ha",
            "s11fq14",
        ],
        "categorical": [
            "cropcode",
            "zone",
            "s11fq13",
        ],
    },
}


def build_matrix(name, config):
    source = BASE / config["file"]

    if not source.exists():
        raise FileNotFoundError(source)

    df = pd.read_csv(source, low_memory=False)

    eligible = (
        df["primary_yield_eligible"].fillna(False).astype(bool)
        & pd.to_numeric(df["yield_kg_ha"], errors="coerce").gt(0)
    )

    sample = df.loc[eligible].copy()

    if sample.empty:
        raise ValueError(f"{name}: no eligible target records")

    numeric_columns = [
        col for col in config["numeric"]
        if col in sample.columns
    ]
    categorical_columns = [
        col for col in config["categorical"]
        if col in sample.columns
    ]

    X = sample[numeric_columns + categorical_columns].copy()

    # Numeric predictors: median imputation using eligible training records.
    for col in numeric_columns:
        X[col] = pd.to_numeric(X[col], errors="coerce")
        median = X[col].median()

        if pd.isna(median):
            X[col] = 0.0
        else:
            X[col] = X[col].fillna(median)

    # Categorical predictors: preserve codes as categories.
    for col in categorical_columns:
        X[col] = (
            X[col]
            .astype("string")
            .fillna("UNKNOWN")
            .replace("", "UNKNOWN")
        )

    X = pd.get_dummies(
        X,
        columns=categorical_columns,
        dtype=int,
    )

    # Remove constant predictors.
    constant_columns = [
        col for col in X.columns
        if X[col].nunique(dropna=False) <= 1
    ]
    X = X.drop(columns=constant_columns)

    if X.empty:
        raise ValueError(f"{name}: no usable predictors remain")

    identifiers = [
        col for col in ID_COLUMNS
        if col in sample.columns
    ]

    record_ids = sample[identifiers].reset_index(drop=True)
    X = X.reset_index(drop=True)

    y = pd.to_numeric(
        sample["yield_kg_ha"],
        errors="coerce",
    ).reset_index(drop=True)

    # Save predictors and target separately.
    X.to_csv(OUTPUT / f"{name}_X.csv", index=False)
    y.rename("yield_kg_ha").to_csv(
        OUTPUT / f"{name}_y.csv",
        index=False,
    )
    record_ids.to_csv(
        OUTPUT / f"{name}_record_ids.csv",
        index=False,
    )

    # Also save a convenient combined file for inspection.
    combined = pd.concat(
        [record_ids, X, y.rename("yield_kg_ha")],
        axis=1,
    )
    combined.to_csv(
        OUTPUT / f"{name}_model_matrix.csv",
        index=False,
    )

    return {
        "dataset": name,
        "source_records": int(len(df)),
        "eligible_records": int(len(sample)),
        "predictor_count": int(X.shape[1]),
        "predictors": list(X.columns),
        "numeric_source_features": numeric_columns,
        "categorical_source_features": categorical_columns,
        "removed_constant_features": constant_columns,
        "target": "yield_kg_ha",
        "target_unit": "kg_per_hectare",
        "outputs": {
            "X": f"{name}_X.csv",
            "y": f"{name}_y.csv",
            "record_ids": f"{name}_record_ids.csv",
            "combined": f"{name}_model_matrix.csv",
        },
    }


def main():
    manifest = {
        "description": "Compact GHS Wave 5 model matrices",
        "field_and_permanent_crops_separated": True,
        "identifiers_excluded_from_predictors": True,
        "target": "yield_kg_ha",
        "target_unit": "kg_per_hectare",
        "train_test_split_created": False,
        "datasets": [],
    }

    for name, config in DATASETS.items():
        result = build_matrix(name, config)
        manifest["datasets"].append(result)

        print(f"\n{name.upper()}")
        print("Eligible records:", result["eligible_records"])
        print("Predictors:", result["predictor_count"])
        print("Removed constant predictors:",
              result["removed_constant_features"])
        print("X:", result["outputs"]["X"])
        print("y:", result["outputs"]["y"])

    path = OUTPUT / "model_matrix_manifest.json"
    path.write_text(json.dumps(manifest, indent=2))

    print("\nModel matrix preparation completed.")
    print("Manifest:", path)


if __name__ == "__main__":
    main()
