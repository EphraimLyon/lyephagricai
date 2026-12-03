from pathlib import Path
import json

import joblib
import numpy as np
import pandas as pd

from scipy.sparse import csr_matrix, issparse, save_npz

from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler


# ============================================================
# 1. PROJECT CONFIGURATION
# ============================================================

PROJECT_ROOT = Path(__file__).resolve().parents[4]

DATA_DIR = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "data"
    / "processed"
)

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
# 2. LOAD TRAINING AND TESTING DATA
# ============================================================

def load_datasets():

    print("\nLoading prepared datasets...")

    required_files = [
        "X_train.csv",
        "X_test.csv",
        "y_train.csv",
        "y_test.csv",
    ]

    for filename in required_files:

        file_path = DATA_DIR / filename

        if not file_path.exists():
            raise FileNotFoundError(
                f"Required file not found: {file_path}"
            )

    X_train = pd.read_csv(DATA_DIR / "X_train.csv")
    X_test = pd.read_csv(DATA_DIR / "X_test.csv")

    y_train = pd.read_csv(DATA_DIR / "y_train.csv")
    y_test = pd.read_csv(DATA_DIR / "y_test.csv")

    y_train = y_train.iloc[:, 0]
    y_test = y_test.iloc[:, 0]

    print("Datasets loaded successfully.")

    print(f"X_train: {X_train.shape}")
    print(f"X_test: {X_test.shape}")

    return X_train, X_test, y_train, y_test


# ============================================================
# 3. VALIDATE FEATURE STRUCTURE
# ============================================================

def validate_features(X_train, X_test):

    print("\nValidating feature structure...")

    expected_features = (
        NUMERICAL_FEATURES
        + CATEGORICAL_FEATURES
    )

    if list(X_train.columns) != expected_features:
        raise ValueError(
            "Training feature columns do not match "
            "the expected feature definitions."
        )

    if list(X_test.columns) != expected_features:
        raise ValueError(
            "Testing feature columns do not match "
            "the expected feature definitions."
        )

    if X_train.empty or X_test.empty:
        raise ValueError("Training or testing dataset is empty.")

    print("Feature structure is valid.")
    print(f"Numerical features: {len(NUMERICAL_FEATURES)}")
    print(f"Categorical features: {len(CATEGORICAL_FEATURES)}")


# ============================================================
# 4. BUILD NUMERICAL PREPROCESSING PIPELINE
# ============================================================

def build_preprocessor():

    print("\nBuilding preprocessing pipelines...")

    numerical_pipeline = Pipeline(
        steps=[
            (
                "imputer",
                SimpleImputer(strategy="median"),
            ),
            (
                "scaler",
                StandardScaler(),
            ),
        ]
    )

    categorical_pipeline = Pipeline(
        steps=[
            (
                "imputer",
                SimpleImputer(strategy="most_frequent"),
            ),
            (
                "encoder",
                OneHotEncoder(handle_unknown="ignore"),
            ),
        ]
    )

    preprocessor = ColumnTransformer(
        transformers=[
            (
                "numerical",
                numerical_pipeline,
                NUMERICAL_FEATURES,
            ),
            (
                "categorical",
                categorical_pipeline,
                CATEGORICAL_FEATURES,
            ),
        ],
        remainder="drop",
    )

    print("Numerical preprocessing configured.")
    print("Categorical preprocessing configured.")

    return preprocessor


# ============================================================
# 5. FIT ON TRAINING DATA AND TRANSFORM BOTH DATASETS
# ============================================================

def transform_datasets(
    preprocessor,
    X_train,
    X_test,
):

    print("\nFitting preprocessing on training data...")

    X_train_transformed = preprocessor.fit_transform(
        X_train
    )

    print("Training preprocessing fitted.")

    print("\nTransforming testing data...")

    X_test_transformed = preprocessor.transform(
        X_test
    )

    print("Testing data transformed.")

    # Convert to CSR sparse matrices for efficient storage.
    X_train_sparse = csr_matrix(X_train_transformed)
    X_test_sparse = csr_matrix(X_test_transformed)

    print("\nTransformation completed.")

    print(
        "Transformed training shape:",
        X_train_sparse.shape,
    )

    print(
        "Transformed testing shape:",
        X_test_sparse.shape,
    )

    return X_train_sparse, X_test_sparse


# ============================================================
# 6. SAVE PREPROCESSOR AND TRANSFORMED DATA
# ============================================================

def save_outputs(
    preprocessor,
    X_train_transformed,
    X_test_transformed,
):

    print("\nSaving preprocessing outputs...")

    save_npz(
        DATA_DIR / "X_train_transformed.npz",
        X_train_transformed,
    )

    save_npz(
        DATA_DIR / "X_test_transformed.npz",
        X_test_transformed,
    )

    joblib.dump(
        preprocessor,
        DATA_DIR / "preprocessor.joblib",
    )

    feature_names = (
        preprocessor.get_feature_names_out()
        .tolist()
    )

    with open(
        DATA_DIR / "transformed_feature_names.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(
            feature_names,
            file,
            indent=4,
        )

    print("Saved:")
    print("- X_train_transformed.npz")
    print("- X_test_transformed.npz")
    print("- preprocessor.joblib")
    print("- transformed_feature_names.json")


# ============================================================
# 7. DISPLAY SUMMARY
# ============================================================

def display_summary(
    X_train_transformed,
    X_test_transformed,
):

    print("\n" + "=" * 60)
    print("LYEPHAGRIC AI - PREPROCESSING SUMMARY")
    print("=" * 60)

    print(
        f"Training matrix: "
        f"{X_train_transformed.shape}"
    )

    print(
        f"Testing matrix: "
        f"{X_test_transformed.shape}"
    )

    print(
        f"Training non-zero values: "
        f"{X_train_transformed.nnz:,}"
    )

    print(
        f"Testing non-zero values: "
        f"{X_test_transformed.nnz:,}"
    )

    print("\nPreprocessor fitted only on training data.")

    print("Testing data transformed without fitting.")

    print("\nPREPROCESSING COMPLETED SUCCESSFULLY.")


# ============================================================
# 8. MAIN EXECUTION
# ============================================================

def main():

    print("\nStarting LyephAgric AI preprocessing...")

    X_train, X_test, y_train, y_test = load_datasets()

    validate_features(
        X_train,
        X_test,
    )

    preprocessor = build_preprocessor()

    X_train_transformed, X_test_transformed = (
        transform_datasets(
            preprocessor,
            X_train,
            X_test,
        )
    )

    save_outputs(
        preprocessor,
        X_train_transformed,
        X_test_transformed,
    )

    display_summary(
        X_train_transformed,
        X_test_transformed,
    )


if __name__ == "__main__":
    main()