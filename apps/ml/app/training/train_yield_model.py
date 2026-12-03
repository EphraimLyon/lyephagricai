
import json
from pathlib import Path

import joblib
import pandas as pd

from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler


# Project paths
BASE_DIR = Path(__file__).resolve().parents[2]
DATASET_PATH = BASE_DIR / "datasets" / "crop_yield.csv"
MODEL_DIR = BASE_DIR / "app" / "models"

MODEL_DIR.mkdir(parents=True, exist_ok=True)

MODEL_PATH = MODEL_DIR / "crop_yield_model.joblib"
METRICS_PATH = MODEL_DIR / "evaluation_metrics.json"


# Input features
NUMERIC_FEATURES = [
    "rainfall_mm",
    "average_temperature_c",
    "area_hectares",
    "fertilizer_kg",
]

CATEGORICAL_FEATURES = [
    "crop_type",
    "soil_type",
    "irrigation",
]

TARGET = "yield_tonnes"


def train_model():
    if not DATASET_PATH.exists():
        raise FileNotFoundError(
            f"Dataset not found: {DATASET_PATH}\n"
            "Create the crop_yield.csv dataset before training."
        )

    data = pd.read_csv(DATASET_PATH)

    required_columns = (
        NUMERIC_FEATURES + CATEGORICAL_FEATURES + [TARGET]
    )

    missing_columns = [
        column for column in required_columns
        if column not in data.columns
    ]

    if missing_columns:
        raise ValueError(
            f"Missing required columns: {missing_columns}"
        )

    data = data[required_columns].copy()

    # Remove rows without a target value.
    data = data.dropna(subset=[TARGET])

    if len(data) < 20:
        raise ValueError(
            "At least 20 labelled records are required "
            "for this initial training experiment."
        )

    X = data[NUMERIC_FEATURES + CATEGORICAL_FEATURES]
    y = data[TARGET]

    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=0.2,
        random_state=42,
    )

    numeric_pipeline = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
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
            ("numeric", numeric_pipeline, NUMERIC_FEATURES),
            (
                "categorical",
                categorical_pipeline,
                CATEGORICAL_FEATURES,
            ),
        ]
    )

    model = Pipeline(
        steps=[
            ("preprocessor", preprocessor),
            (
                "regressor",
                RandomForestRegressor(
                    n_estimators=100,
                    random_state=42,
                    n_jobs=-1,
                ),
            ),
        ]
    )

    model.fit(X_train, y_train)

    predictions = model.predict(X_test)

    metrics = {
        "model": "RandomForestRegressor",
        "training_records": len(X_train),
        "testing_records": len(X_test),
        "mae": float(mean_absolute_error(y_test, predictions)),
        "rmse": float(
            mean_squared_error(y_test, predictions) ** 0.5
        ),
        "r2": float(r2_score(y_test, predictions)),
    }

    joblib.dump(model, MODEL_PATH)

    with open(METRICS_PATH, "w", encoding="utf-8") as file:
        json.dump(metrics, file, indent=4)

    print("Training completed.")
    print(json.dumps(metrics, indent=4))
    print(f"Model saved to: {MODEL_PATH}")


if __name__ == "__main__":
    train_model()
