from pathlib import Path
import json

import joblib
import numpy as np
import pandas as pd

from sklearn.base import clone
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import (
    mean_absolute_error,
    mean_squared_error,
    r2_score,
)
from sklearn.pipeline import Pipeline


# ============================================================
# 1. PROJECT PATHS AND CONFIGURATION
# ============================================================

PROJECT_ROOT = Path(__file__).resolve().parents[4]

DATA_DIR = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "data"
    / "processed"
)

MODEL_DIR = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "models"
    / "baseline"
)

REPORT_DIR = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "reports"
    / "model_evaluation"
)

TARGET_COLUMN = "yield_kg_per_hectare"

RANDOM_STATE = 42


# ============================================================
# 2. LOAD TRAINING AND TESTING DATA
# ============================================================

def load_datasets():

    print("\nLoading training and testing datasets...")

    X_train = pd.read_csv(DATA_DIR / "X_train.csv")
    X_test = pd.read_csv(DATA_DIR / "X_test.csv")

    y_train = pd.read_csv(DATA_DIR / "y_train.csv").iloc[:, 0]
    y_test = pd.read_csv(DATA_DIR / "y_test.csv").iloc[:, 0]

    preprocessor = joblib.load(
        DATA_DIR / "preprocessor.joblib"
    )

    print("Datasets and preprocessor loaded successfully.")

    print(f"Training records: {len(X_train):,}")
    print(f"Testing records: {len(X_test):,}")
    print(f"Input features: {X_train.shape[1]}")

    if len(X_train) != len(y_train):
        raise ValueError("Training features and target have different lengths.")

    if len(X_test) != len(y_test):
        raise ValueError("Testing features and target have different lengths.")

    if list(X_train.columns) != list(X_test.columns):
        raise ValueError("Training and testing feature columns do not match.")

    return X_train, X_test, y_train, y_test, preprocessor


# ============================================================
# 3. BUILD MODELS
# ============================================================

def build_models(preprocessor):

    print("\nBuilding baseline regression models...")

    dummy_pipeline = Pipeline(
        steps=[
            ("preprocessor", clone(preprocessor)),
            (
                "model",
                DummyRegressor(strategy="mean"),
            ),
        ]
    )

    random_forest_pipeline = Pipeline(
        steps=[
            ("preprocessor", clone(preprocessor)),
            (
                "model",
                RandomForestRegressor(
                    n_estimators=300,
                    max_depth=None,
                    min_samples_split=2,
                    min_samples_leaf=2,
                    max_features=1.0,
                    random_state=RANDOM_STATE,
                    n_jobs=-1,
                ),
            ),
        ]
    )

    return {
        "Dummy Regressor": dummy_pipeline,
        "Random Forest": random_forest_pipeline,
    }


# ============================================================
# 4. CALCULATE EVALUATION METRICS
# ============================================================

def calculate_metrics(actual, predicted):

    mae = mean_absolute_error(actual, predicted)

    mse = mean_squared_error(actual, predicted)

    rmse = np.sqrt(mse)

    r2 = r2_score(actual, predicted)

    return {
        "MAE": float(mae),
        "RMSE": float(rmse),
        "R2": float(r2),
    }


# ============================================================
# 5. TRAIN AND EVALUATE MODELS
# ============================================================

def train_and_evaluate(
    models,
    X_train,
    X_test,
    y_train,
    y_test,
):

    print("\n" + "=" * 60)
    print("TRAINING BASELINE REGRESSION MODELS")
    print("=" * 60)

    trained_models = {}
    predictions = {}
    evaluation_results = {}

    for model_name, pipeline in models.items():

        print(f"\nTraining {model_name}...")

        pipeline.fit(
            X_train,
            y_train,
        )

        print(f"{model_name} training completed.")

        print(f"Evaluating {model_name}...")

        predicted = pipeline.predict(X_test)

        metrics = calculate_metrics(
            y_test,
            predicted,
        )

        trained_models[model_name] = pipeline
        predictions[model_name] = predicted
        evaluation_results[model_name] = metrics

        print(f"\n{model_name} results:")

        print(f"MAE:  {metrics['MAE']:,.2f} kg/ha")
        print(f"RMSE: {metrics['RMSE']:,.2f} kg/ha")
        print(f"R²:   {metrics['R2']:.4f}")

    return trained_models, predictions, evaluation_results


# ============================================================
# 6. CROP-SPECIFIC EVALUATION
# ============================================================

def evaluate_by_crop(
    X_test,
    y_test,
    predictions,
):

    print("\n" + "=" * 60)
    print("CROP-SPECIFIC MODEL EVALUATION")
    print("=" * 60)

    results = []

    crop_values = X_test["crop"].reset_index(drop=True)
    actual_values = y_test.reset_index(drop=True)

    for model_name, predicted_values in predictions.items():

        predicted_values = np.asarray(predicted_values)

        for crop in sorted(crop_values.unique()):

            mask = crop_values == crop

            actual_crop = actual_values[mask]
            predicted_crop = predicted_values[mask]

            metrics = calculate_metrics(
                actual_crop,
                predicted_crop,
            )

            row = {
                "model": model_name,
                "crop": crop,
                "records": int(mask.sum()),
                **metrics,
            }

            results.append(row)

            print(
                f"{model_name} | {crop} | "
                f"Records: {mask.sum()} | "
                f"MAE: {metrics['MAE']:,.2f} | "
                f"RMSE: {metrics['RMSE']:,.2f} | "
                f"R²: {metrics['R2']:.4f}"
            )

    return pd.DataFrame(results)


# ============================================================
# 7. SAVE PREDICTIONS
# ============================================================

def save_predictions(
    X_test,
    y_test,
    predictions,
):

    print("\nSaving test predictions...")

    prediction_df = pd.DataFrame({
        "crop": X_test["crop"].reset_index(drop=True),
        "actual_yield_kg_per_hectare": (
            y_test.reset_index(drop=True)
        ),
    })

    for model_name, predicted_values in predictions.items():

        safe_name = (
            model_name.lower()
            .replace(" ", "_")
        )

        prediction_df[
            f"{safe_name}_predicted_yield_kg_per_hectare"
        ] = predicted_values

        prediction_df[
            f"{safe_name}_absolute_error"
        ] = np.abs(
            prediction_df["actual_yield_kg_per_hectare"]
            - prediction_df[
                f"{safe_name}_predicted_yield_kg_per_hectare"
            ]
        )

    REPORT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    prediction_df.to_csv(
        REPORT_DIR / "baseline_predictions.csv",
        index=False,
    )

    print("Saved baseline_predictions.csv")


# ============================================================
# 8. SAVE MODELS AND REPORTS
# ============================================================

def save_results(
    trained_models,
    evaluation_results,
    crop_results,
):

    print("\nSaving trained models and evaluation reports...")

    MODEL_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    REPORT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    for model_name, model in trained_models.items():

        safe_name = (
            model_name.lower()
            .replace(" ", "_")
        )

        joblib.dump(
            model,
            MODEL_DIR / f"{safe_name}_pipeline.joblib",
        )

    overall_df = pd.DataFrame.from_dict(
        evaluation_results,
        orient="index",
    )

    overall_df.index.name = "model"

    overall_df.to_csv(
        REPORT_DIR / "baseline_model_metrics.csv"
    )

    crop_results.to_csv(
        REPORT_DIR / "crop_specific_metrics.csv",
        index=False,
    )

    metrics_json = {
        name: metrics
        for name, metrics in evaluation_results.items()
    }

    with open(
        REPORT_DIR / "baseline_model_metrics.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(
            metrics_json,
            file,
            indent=4,
        )

    # Select the best model using overall test MAE.
    # This is a provisional selection, not final model approval.

    best_model_name = min(
        evaluation_results,
        key=lambda name: evaluation_results[name]["MAE"],
    )

    joblib.dump(
        trained_models[best_model_name],
        MODEL_DIR / "best_baseline_pipeline.joblib",
    )

    metadata = {
        "project": "LyephAgric AI",
        "dataset": "Synthetic crop-yield dataset",
        "target": TARGET_COLUMN,
        "best_baseline_model_by_test_mae": best_model_name,
        "selection_status": "Provisional baseline selection",
        "models": list(trained_models.keys()),
        "evaluation_metrics": [
            "MAE",
            "RMSE",
            "R2",
        ],
        "random_state": RANDOM_STATE,
    }

    with open(
        MODEL_DIR / "model_metadata.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(
            metadata,
            file,
            indent=4,
        )

    print("\nSaved model files:")
    print("- dummy_regressor_pipeline.joblib")
    print("- random_forest_pipeline.joblib")
    print("- best_baseline_pipeline.joblib")
    print("- model_metadata.json")

    print("\nSaved evaluation reports:")
    print("- baseline_model_metrics.csv")
    print("- baseline_model_metrics.json")
    print("- crop_specific_metrics.csv")
    print("- baseline_predictions.csv")

    print(f"\nProvisional best model: {best_model_name}")


# ============================================================
# 9. DISPLAY FINAL RESULTS
# ============================================================

def display_results(evaluation_results):

    print("\n" + "=" * 60)
    print("LYEPHAGRIC AI - BASELINE MODEL RESULTS")
    print("=" * 60)

    results_df = pd.DataFrame.from_dict(
        evaluation_results,
        orient="index",
    )

    print(
        results_df.round(4).to_string()
    )

    best_model = min(
        evaluation_results,
        key=lambda name: evaluation_results[name]["MAE"],
    )

    print(f"\nBest baseline by MAE: {best_model}")

    print("\nBASELINE MODEL TRAINING COMPLETED.")


# ============================================================
# 10. MAIN EXECUTION
# ============================================================

def main():

    print("\nStarting LyephAgric AI baseline model training...")

    (
        X_train,
        X_test,
        y_train,
        y_test,
        preprocessor,
    ) = load_datasets()

    models = build_models(preprocessor)

    (
        trained_models,
        predictions,
        evaluation_results,
    ) = train_and_evaluate(
        models,
        X_train,
        X_test,
        y_train,
        y_test,
    )

    crop_results = evaluate_by_crop(
        X_test,
        y_test,
        predictions,
    )

    save_predictions(
        X_test,
        y_test,
        predictions,
    )

    save_results(
        trained_models,
        evaluation_results,
        crop_results,
    )

    display_results(evaluation_results)


if __name__ == "__main__":
    main()