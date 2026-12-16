from pathlib import Path
import json

import numpy as np
import pandas as pd

from sklearn.model_selection import train_test_split


# ============================================================
# 1. PROJECT PATHS AND CONFIGURATION
# ============================================================

PROJECT_ROOT = Path(__file__).resolve().parents[4]

DATASET_PATH = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "data"
    / "raw"
    / "crop_yield_synthetic.csv"
)

OUTPUT_DIR = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "data"
    / "processed"
)

TARGET_COLUMN = "yield_kg_per_hectare"

TEST_SIZE = 0.20
RANDOM_STATE = 42


# ============================================================
# 2. EXPECTED DATASET COLUMNS
# ============================================================

EXPECTED_COLUMNS = [
    "record_id",
    "state",
    "agroecological_zone",
    "crop",
    "variety",
    "farm_size_ha",
    "soil_type",
    "soil_ph",
    "organic_matter_pct",
    "annual_rainfall_mm",
    "mean_temperature_c",
    "irrigation",
    "fertilizer_n_kg_ha",
    "fertilizer_p_kg_ha",
    "fertilizer_k_kg_ha",
    "planting_material_type",
    "planting_material_rate",
    "planting_material_unit",
    "pest_pressure_score",
    "disease_pressure_score",
    "planting_month",
    "weed_control",
    "yield_kg_per_hectare",
    "total_yield_kg",
]


# ============================================================
# 3. FEATURE DEFINITIONS
# ============================================================

NUMERICAL_FEATURES = [
    "farm_size_ha",
    "soil_ph",
    "organic_matter_pct",
    "annual_rainfall_mm",
    "mean_temperature_c",
    "fertilizer_n_kg_ha",
    "fertilizer_p_kg_ha",
    "fertilizer_k_kg_ha",
    "pest_pressure_score",
    "disease_pressure_score",
    "planting_month_sin",
    "planting_month_cos",
]

CATEGORICAL_FEATURES = [
    "state",
    "agroecological_zone",
    "crop",
    "variety",
    "soil_type",
    "irrigation",
    "planting_material_type",
    "planting_material_unit",
    "weed_control",
]


# ============================================================
# 4. LOAD DATASET
# ============================================================

def load_dataset():

    print("\nLoading synthetic crop-yield dataset...")

    if not DATASET_PATH.exists():
        raise FileNotFoundError(
            f"Dataset not found: {DATASET_PATH}"
        )

    df = pd.read_csv(DATASET_PATH)

    print("Dataset loaded successfully.")
    print(f"Records: {len(df):,}")
    print(f"Columns: {len(df.columns)}")

    missing_columns = [
        column
        for column in EXPECTED_COLUMNS
        if column not in df.columns
    ]

    unexpected_columns = [
        column
        for column in df.columns
        if column not in EXPECTED_COLUMNS
    ]

    if missing_columns:
        raise ValueError(
            f"Missing expected columns: {missing_columns}"
        )

    if unexpected_columns:
        raise ValueError(
            f"Unexpected columns detected: {unexpected_columns}"
        )

    if df.isnull().any().any():
        missing_summary = df.isnull().sum()
        raise ValueError(
            "Dataset contains missing values:\n"
            f"{missing_summary[missing_summary > 0]}"
        )

    if df[TARGET_COLUMN].isnull().any():
        raise ValueError(
            "The prediction target contains missing values."
        )

    if (df[TARGET_COLUMN] <= 0).any():
        raise ValueError(
            "The prediction target contains zero or negative values."
        )

    return df


# ============================================================
# 5. FEATURE ENGINEERING
# ============================================================

def engineer_features(df):

    print("\nEngineering model features...")

    df = df.copy()

    # Convert planting month into cyclical features.
    #
    # December and January are adjacent months.
    # Sine and cosine represent this circular relationship.

    month = df["planting_month"]

    df["planting_month_sin"] = np.sin(
        2 * np.pi * month / 12
    )

    df["planting_month_cos"] = np.cos(
        2 * np.pi * month / 12
    )

    print("Created planting_month_sin.")
    print("Created planting_month_cos.")

    return df


# ============================================================
# 6. SELECT MODEL FEATURES AND TARGET
# ============================================================

def select_features(df):

    print("\nSelecting model features...")

    feature_columns = (
        NUMERICAL_FEATURES
        + CATEGORICAL_FEATURES
    )

    missing_features = [
        column
        for column in feature_columns
        if column not in df.columns
    ]

    if missing_features:
        raise ValueError(
            f"Missing model features: {missing_features}"
        )

    X = df[feature_columns].copy()

    y = df[TARGET_COLUMN].copy()

    # Ensure categorical values are treated as text.
    for column in CATEGORICAL_FEATURES:
        X[column] = X[column].astype(str)

    print(f"Selected numerical features: {len(NUMERICAL_FEATURES)}")
    print(f"Selected categorical features: {len(CATEGORICAL_FEATURES)}")
    print(f"Total input features: {len(feature_columns)}")

    print("\nExcluded from model inputs:")
    print("- record_id")
    print("- planting_material_rate")
    print("- planting_month (replaced by sine and cosine)")
    print("- total_yield_kg")
    print("- yield_kg_per_hectare (used as target)")

    return X, y, feature_columns


# ============================================================
# 7. SPLIT TRAINING AND TESTING DATA
# ============================================================

def split_dataset(X, y):

    print("\nSplitting training and testing datasets...")

    # Stratification ensures each crop is represented
    # proportionally in both datasets.

    crop_stratification = X["crop"]

    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=TEST_SIZE,
        random_state=RANDOM_STATE,
        stratify=crop_stratification,
    )

    print("\nDataset split completed.")

    print(f"Training records: {len(X_train):,}")
    print(f"Testing records: {len(X_test):,}")

    print(
        f"Training percentage: "
        f"{len(X_train) / len(X) * 100:.1f}%"
    )

    print(
        f"Testing percentage: "
        f"{len(X_test) / len(X) * 100:.1f}%"
    )

    return X_train, X_test, y_train, y_test


# ============================================================
# 8. SAVE PROCESSED DATASETS
# ============================================================

def save_datasets(
    X_train,
    X_test,
    y_train,
    y_test,
    feature_columns,
):

    print("\nSaving processed datasets...")

    OUTPUT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    X_train.to_csv(
        OUTPUT_DIR / "X_train.csv",
        index=False,
    )

    X_test.to_csv(
        OUTPUT_DIR / "X_test.csv",
        index=False,
    )

    y_train.to_frame(name=TARGET_COLUMN).to_csv(
        OUTPUT_DIR / "y_train.csv",
        index=False,
    )

    y_test.to_frame(name=TARGET_COLUMN).to_csv(
        OUTPUT_DIR / "y_test.csv",
        index=False,
    )

    metadata = {
        "project": "LyephAgric AI",
        "dataset_type": "synthetic",
        "original_records": 5000,
        "target_column": TARGET_COLUMN,
        "training_records": len(X_train),
        "testing_records": len(X_test),
        "test_size": TEST_SIZE,
        "random_state": RANDOM_STATE,
        "numerical_features": NUMERICAL_FEATURES,
        "categorical_features": CATEGORICAL_FEATURES,
        "all_features": feature_columns,
        "excluded_columns": [
            "record_id",
            "planting_material_rate",
            "planting_month",
            "total_yield_kg",
            TARGET_COLUMN,
        ],
        "outliers": (
            "Retained for initial model development; "
            "not automatically removed."
        ),
    }

    with open(
        OUTPUT_DIR / "preparation_metadata.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(
            metadata,
            file,
            indent=4,
        )

    print("\nSaved files:")

    for file_path in sorted(OUTPUT_DIR.iterdir()):
        if file_path.is_file():
            print(f"- {file_path.name}")

    print(f"\nOutput directory: {OUTPUT_DIR}")


# ============================================================
# 9. DISPLAY FINAL SUMMARY
# ============================================================

def display_summary(
    X_train,
    X_test,
    y_train,
    y_test,
):

    print("\n" + "=" * 60)
    print("LYEPHAGRIC AI - DATA PREPARATION SUMMARY")
    print("=" * 60)

    print(f"Training input shape: {X_train.shape}")
    print(f"Testing input shape: {X_test.shape}")

    print(f"Training target shape: {y_train.shape}")
    print(f"Testing target shape: {y_test.shape}")

    print("\nCrop distribution in training data:")

    print(
        X_train["crop"]
        .value_counts()
        .sort_index()
        .to_string()
    )

    print("\nCrop distribution in testing data:")

    print(
        X_test["crop"]
        .value_counts()
        .sort_index()
        .to_string()
    )

    print("\nTarget summary:")

    print(
        y_train.describe().round(2).to_string()
    )

    print("\nDATA PREPARATION COMPLETED SUCCESSFULLY.")


# ============================================================
# 10. MAIN EXECUTION
# ============================================================

def main():

    print("\nStarting LyephAgric AI data preparation...")

    df = load_dataset()

    df = engineer_features(df)

    X, y, feature_columns = select_features(df)

    X_train, X_test, y_train, y_test = split_dataset(
        X,
        y,
    )

    save_datasets(
        X_train,
        X_test,
        y_train,
        y_test,
        feature_columns,
    )

    display_summary(
        X_train,
        X_test,
        y_train,
        y_test,
    )


if __name__ == "__main__":
    main()