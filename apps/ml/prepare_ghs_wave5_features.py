from pathlib import Path
import json

import pandas as pd


BASE = Path("apps/ml/data/processed")
OUTPUT = BASE / "features"
OUTPUT.mkdir(parents=True, exist_ok=True)

IDENTIFIERS = [
    "zone", "state", "lga", "sector", "ea",
    "hhid", "plotid", "cropcode",
]

# Variables available before harvest that may help explain yield.
COMMON_FEATURES = [
    "cropcode",
    "zone",
    "state",
    "lga",
    "sector",
    "s11fq2",
    "s11fq3",
    "s11fq4",
    "s11fq5a",
    "s11fq5b",
    "s11fq5c",
    "s11fq13",
    "s11fq14",
    "s11fq15",
    "s11fq16",
    "s11fq17",
    "s11fq18",
    "s11fq19",
    "s11fq20",
    "s11fq21",
    "s11fq22",
    "s11fq23",
    "s11fq24",
    "selected_plot_area_ha",
    "crop_area_ha",
]

# These variables are categorical codes, not continuous measurements.
CATEGORICAL_FEATURES = [
    "cropcode",
    "zone",
    "state",
    "lga",
    "sector",
    "s11fq2",
    "s11fq4",
    "s11fq5b",
    "s11fq5c",
    "s11fq13",
    "s11fq15",
    "s11fq16",
    "s11fq17",
    "s11fq18",
    "s11fq19",
    "s11fq20",
    "s11fq21",
    "s11fq22",
    "s11fq23",
    "s11fq24",
]

DATASETS = {
    "field_crop": {
        "file": "field_crop_preprocessed.csv",
        "quantity": "field_quantity_kg",
    },
    "permanent_crop": {
        "file": "permanent_crop_preprocessed.csv",
        "quantity": "tree_quantity_kg",
    },
}


def prepare_dataset(name, config):
    source = BASE / config["file"]

    if not source.exists():
        raise FileNotFoundError(f"Missing processed dataset: {source}")

    df = pd.read_csv(source, low_memory=False)

    required = {"primary_yield_eligible", "yield_kg_ha"}
    missing = required.difference(df.columns)

    if missing:
        raise ValueError(f"{name}: missing required columns: {sorted(missing)}")

    available = [
        column for column in COMMON_FEATURES
        if column in df.columns
    ]

    if not available:
        raise ValueError(f"{name}: no candidate feature columns found")

    X = df[available].copy()

    categorical = [
        column for column in CATEGORICAL_FEATURES
        if column in X.columns
    ]
    numeric = [
        column for column in X.columns
        if column not in categorical
    ]

    # Encode categorical variables without assigning false numeric meaning.
    for column in categorical:
        X[column] = (
            X[column]
            .astype("string")
            .fillna("UNKNOWN")
            .replace("", "UNKNOWN")
        )

    # Convert measurements to numeric and impute missing values.
    for column in numeric:
        X[column] = pd.to_numeric(X[column], errors="coerce")

        if X[column].notna().any():
            median = X[column].median()
            X[column] = X[column].fillna(median)
        else:
            X[column] = X[column].fillna(0)

    # One-hot encode categories.
    X = pd.get_dummies(
        X,
        columns=categorical,
        dummy_na=False,
        dtype=int,
    )

    # Keep identifiers outside the model feature matrix.
    identifiers = [
        column for column in IDENTIFIERS
        if column in df.columns
    ]
    record_ids = df[identifiers].copy()

    # All-record feature matrix is retained for future inference work.
    all_features = pd.concat(
        [record_ids.reset_index(drop=True), X.reset_index(drop=True)],
        axis=1,
    )

    all_features.to_csv(
        OUTPUT / f"{name}_features_all.csv",
        index=False,
    )

    # Only eligible records enter the current supervised target dataset.
    eligible = (
        df["primary_yield_eligible"].fillna(False).astype(bool)
        & pd.to_numeric(df["yield_kg_ha"], errors="coerce").gt(0)
    )

    training = pd.concat(
        [
            record_ids.loc[eligible].reset_index(drop=True),
            X.loc[eligible].reset_index(drop=True),
            pd.to_numeric(
                df.loc[eligible, "yield_kg_ha"],
                errors="coerce",
            ).rename("yield_kg_ha").reset_index(drop=True),
        ],
        axis=1,
    )

    training.to_csv(
        OUTPUT / f"{name}_training.csv",
        index=False,
    )

    return {
        "dataset": name,
        "source_file": str(source),
        "source_records": int(len(df)),
        "eligible_target_records": int(eligible.sum()),
        "feature_count": int(X.shape[1]),
        "feature_columns": list(X.columns),
        "categorical_source_columns": categorical,
        "numeric_source_columns": numeric,
        "training_output": f"{name}_training.csv",
        "all_features_output": f"{name}_features_all.csv",
        "target": "yield_kg_ha",
        "target_unit": "kg_per_hectare",
        "split_created": False,
    }


def main():
    manifest = {
        "description": (
            "GHS Wave 5 feature preparation. "
            "Field and permanent crops remain separate."
        ),
        "target": "yield_kg_ha",
        "target_unit": "kg_per_hectare",
        "post_harvest_predictors_excluded": True,
        "train_test_split_created": False,
        "datasets": [],
    }

    for name, config in DATASETS.items():
        result = prepare_dataset(name, config)
        manifest["datasets"].append(result)

        print(f"\n{name.upper()}")
        print("Source records:", result["source_records"])
        print("Eligible target records:", result["eligible_target_records"])
        print("Encoded features:", result["feature_count"])
        print("Training output:", result["training_output"])
        print("All features output:", result["all_features_output"])

    manifest_path = OUTPUT / "feature_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2))

    print("\nFeature preparation completed.")
    print("Manifest:", manifest_path)


if __name__ == "__main__":
    main()
