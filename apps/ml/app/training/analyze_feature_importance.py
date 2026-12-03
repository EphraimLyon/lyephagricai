
from pathlib import Path

import json
import joblib
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt

from sklearn.base import clone
from sklearn.inspection import permutation_importance
from sklearn.metrics import (
    mean_absolute_error,
    mean_squared_error,
    r2_score,
)
from sklearn.model_selection import train_test_split


# --------------------------------------------------
# 1. PROJECT PATHS
# --------------------------------------------------

PROJECT_ROOT = Path(__file__).resolve().parents[4]

PROCESSED_DATA_DIR = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "data"
    / "processed"
)

MODEL_PATH = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "models"
    / "baseline"
    / "random_forest_pipeline.joblib"
)

OUTPUT_DIR = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "reports"
    / "model_evaluation"
    / "feature_importance"
)

OUTPUT_DIR.mkdir(parents=True, exist_ok=True)


# --------------------------------------------------
# 2. CONFIGURATION
# --------------------------------------------------

RANDOM_STATE = 42
VALIDATION_SIZE = 0.20
PERMUTATION_REPEATS = 10


# --------------------------------------------------
# 3. LOAD TRAINING DATA
# --------------------------------------------------

def load_training_data():

    print("\nLoading training datasets...")

    X_train = pd.read_csv(
        PROCESSED_DATA_DIR / "X_train.csv"
    )

    y_train = pd.read_csv(
        PROCESSED_DATA_DIR / "y_train.csv"
    ).squeeze("columns")

    model = joblib.load(MODEL_PATH)

    print("Training data and model loaded.")
    print(f"Training records: {len(X_train)}")
    print(f"Features: {X_train.shape[1]}")

    return X_train, y_train, model


# --------------------------------------------------
# 4. CREATE INTERNAL VALIDATION SPLIT
# --------------------------------------------------

def create_validation_split(X_train, y_train):

    print("\nCreating internal validation split...")

    X_fit, X_validation, y_fit, y_validation = (
        train_test_split(
            X_train,
            y_train,
            test_size=VALIDATION_SIZE,
            random_state=RANDOM_STATE,
            stratify=X_train["crop"],
        )
    )

    print(f"Model fitting records: {len(X_fit)}")
    print(f"Validation records: {len(X_validation)}")

    return (
        X_fit,
        X_validation,
        y_fit,
        y_validation,
    )


# --------------------------------------------------
# 5. FIT A FRESH MODEL
# --------------------------------------------------

def fit_validation_model(
    saved_model,
    X_fit,
    y_fit,
):

    print("\nPreparing a fresh Random Forest pipeline...")

    model = clone(saved_model)

    # Avoid nested parallel processing.
    # Permutation importance will parallelise
    # the feature evaluation instead.
    parallel_params = {
        name: 1
        for name in model.get_params(deep=True)
        if name.endswith("n_jobs")
    }

    if parallel_params:
        model.set_params(**parallel_params)

    print("Training model on internal training split...")

    model.fit(X_fit, y_fit)

    print("Validation model training completed.")

    return model


# --------------------------------------------------
# 6. EVALUATE VALIDATION PERFORMANCE
# --------------------------------------------------

def evaluate_validation_model(
    model,
    X_validation,
    y_validation,
):

    print("\nEvaluating validation performance...")

    predictions = model.predict(X_validation)

    mae = mean_absolute_error(
        y_validation,
        predictions,
    )

    rmse = np.sqrt(
        mean_squared_error(
            y_validation,
            predictions,
        )
    )

    r2 = r2_score(
        y_validation,
        predictions,
    )

    results = {
        "validation_records": len(y_validation),
        "MAE_kg_ha": float(mae),
        "RMSE_kg_ha": float(rmse),
        "R2": float(r2),
    }

    print("\nINTERNAL VALIDATION RESULTS")
    print("=" * 55)
    print(f"MAE:  {mae:.2f} kg/ha")
    print(f"RMSE: {rmse:.2f} kg/ha")
    print(f"R2:   {r2:.4f}")

    output_path = OUTPUT_DIR / "validation_metrics.json"

    with open(output_path, "w", encoding="utf-8") as file:
        json.dump(results, file, indent=4)

    return predictions


# --------------------------------------------------
# 7. CALCULATE PERMUTATION IMPORTANCE
# --------------------------------------------------

def calculate_feature_importance(
    model,
    X_validation,
    y_validation,
):

    print("\nCalculating permutation feature importance...")

    print(
        f"Number of repeats: {PERMUTATION_REPEATS}"
    )

    importance = permutation_importance(
        estimator=model,
        X=X_validation,
        y=y_validation,
        scoring="neg_mean_absolute_error",
        n_repeats=PERMUTATION_REPEATS,
        random_state=RANDOM_STATE,
        n_jobs=-1,
    )

    importance_df = pd.DataFrame({
        "feature": X_validation.columns,
        "importance_mean": importance.importances_mean,
        "importance_std": importance.importances_std,
    })

    importance_df = importance_df.sort_values(
        by="importance_mean",
        ascending=False,
    ).reset_index(drop=True)

    importance_df["importance_rank"] = (
        np.arange(1, len(importance_df) + 1)
    )

    importance_df["interpretation"] = np.where(
        importance_df["importance_mean"] > 0,
        "Performance worsened when shuffled",
        "No measurable benefit or possible noise",
    )

    output_path = OUTPUT_DIR / "feature_importance.csv"

    importance_df.to_csv(
        output_path,
        index=False,
    )

    print("\nFEATURE IMPORTANCE RESULTS")
    print("=" * 75)

    print(
        importance_df[
            [
                "importance_rank",
                "feature",
                "importance_mean",
                "importance_std",
            ]
        ].to_string(index=False)
    )

    print("\nSaved feature_importance.csv")

    return importance_df


# --------------------------------------------------
# 8. GENERATE FEATURE IMPORTANCE CHART
# --------------------------------------------------

def generate_importance_chart(importance_df):

    print("\nGenerating feature importance chart...")

    chart_data = importance_df.sort_values(
        by="importance_mean",
        ascending=True,
    )

    plt.figure(figsize=(12, 9))

    plt.barh(
        chart_data["feature"],
        chart_data["importance_mean"],
        xerr=chart_data["importance_std"],
        capsize=3,
    )

    plt.axvline(
        x=0,
        linestyle="--",
        linewidth=1,
    )

    plt.xlabel(
        "Increase in validation MAE after shuffling (kg/ha)"
    )

    plt.ylabel("Agricultural features")

    plt.title(
        "LyephAgric AI - Random Forest Feature Importance"
    )

    plt.tight_layout()

    chart_path = (
        OUTPUT_DIR / "feature_importance.png"
    )

    plt.savefig(
        chart_path,
        dpi=300,
        bbox_inches="tight",
    )

    plt.close()

    print(f"Saved chart: {chart_path}")


# --------------------------------------------------
# 9. MAIN EXECUTION
# --------------------------------------------------

def main():

    print("\nStarting LyephAgric AI feature importance analysis...")

    X_train, y_train, saved_model = load_training_data()

    (
        X_fit,
        X_validation,
        y_fit,
        y_validation,
    ) = create_validation_split(
        X_train,
        y_train,
    )

    validation_model = fit_validation_model(
        saved_model,
        X_fit,
        y_fit,
    )

    evaluate_validation_model(
        validation_model,
        X_validation,
        y_validation,
    )

    importance_df = calculate_feature_importance(
        validation_model,
        X_validation,
        y_validation,
    )

    generate_importance_chart(
        importance_df
    )

    print("\n" + "=" * 65)
    print("FEATURE IMPORTANCE ANALYSIS COMPLETED")
    print("=" * 65)

    print(f"\nReports saved to: {OUTPUT_DIR}")


if __name__ == "__main__":
    main()
