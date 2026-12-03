from pathlib import Path

import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import joblib

from sklearn.metrics import (
    mean_absolute_error,
    mean_squared_error,
    r2_score,
)


# ============================================================
# 1. PROJECT PATHS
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

CHART_DIR = REPORT_DIR / "diagnostics"

TARGET_COLUMN = "yield_kg_per_hectare"


# ============================================================
# 2. LOAD DATA AND TRAINED MODEL
# ============================================================

def load_data():

    print("\nLoading datasets and trained model...")

    X_train = pd.read_csv(DATA_DIR / "X_train.csv")
    X_test = pd.read_csv(DATA_DIR / "X_test.csv")

    y_train = pd.read_csv(
        DATA_DIR / "y_train.csv"
    ).iloc[:, 0]

    y_test = pd.read_csv(
        DATA_DIR / "y_test.csv"
    ).iloc[:, 0]

    model = joblib.load(
        MODEL_DIR / "random_forest_pipeline.joblib"
    )

    predictions = model.predict(X_test)

    print("Data and model loaded successfully.")

    return X_train, X_test, y_train, y_test, predictions


# ============================================================
# 3. BUILD CROP-AVERAGE BASELINE
# ============================================================

def build_crop_average_baseline(
    X_train,
    y_train,
    X_test,
):

    print("\nBuilding crop-average baseline...")

    training_data = X_train[["crop"]].copy()

    training_data[TARGET_COLUMN] = (
        y_train.reset_index(drop=True)
    )

    crop_means = (
        training_data
        .groupby("crop")[TARGET_COLUMN]
        .mean()
    )

    global_mean = float(y_train.mean())

    predictions = (
        X_test["crop"]
        .map(crop_means)
        .fillna(global_mean)
        .to_numpy()
    )

    print("Crop-average baseline created.")

    return predictions


# ============================================================
# 4. CALCULATE PERFORMANCE METRICS
# ============================================================

def calculate_metrics(actual, predicted):

    actual = np.asarray(actual)
    predicted = np.asarray(predicted)

    absolute_errors = np.abs(actual - predicted)

    mae = mean_absolute_error(actual, predicted)

    rmse = np.sqrt(
        mean_squared_error(actual, predicted)
    )

    r2 = r2_score(actual, predicted)

    mape = np.mean(
        absolute_errors / np.maximum(np.abs(actual), 1e-10)
    ) * 100

    wape = (
        np.sum(absolute_errors)
        / np.sum(np.abs(actual))
    ) * 100

    return {
        "MAE_kg_ha": float(mae),
        "RMSE_kg_ha": float(rmse),
        "R2": float(r2),
        "MAPE_percent": float(mape),
        "WAPE_percent": float(wape),
    }


# ============================================================
# 5. COMPARE THE THREE BASELINES
# ============================================================

def compare_models(
    y_train,
    y_test,
    random_forest_predictions,
    crop_average_predictions,
):

    print("\nComparing baseline models...")

    results = {}

    results["Global Mean Dummy"] = calculate_metrics(
        y_test,
        np.full(len(y_test), np.mean(y_train)),
    )

    results["Crop Average"] = calculate_metrics(
        y_test,
        crop_average_predictions,
    )

    results["Random Forest"] = calculate_metrics(
        y_test,
        random_forest_predictions,
    )

    results_df = pd.DataFrame.from_dict(
        results,
        orient="index",
    )

    results_df.index.name = "model"

    print("\nOVERALL MODEL COMPARISON")
    print("=" * 75)

    print(
        results_df.round(4).to_string()
    )

    results_df.to_csv(
        REPORT_DIR / "baseline_comparison.csv"
    )

    return results_df


# ============================================================
# 6. CROP-SPECIFIC DIAGNOSTICS
# ============================================================

def evaluate_crops(
    X_test,
    y_test,
    random_forest_predictions,
    crop_average_predictions,
):

    print("\nCalculating crop-specific diagnostics...")

    crop_values = X_test["crop"].reset_index(drop=True)
    actual_values = y_test.reset_index(drop=True)

    results = []

    for crop in sorted(crop_values.unique()):

        mask = crop_values == crop

        actual = actual_values[mask].to_numpy()

        rf_predictions = (
            random_forest_predictions[mask.to_numpy()]
        )

        crop_predictions = (
            crop_average_predictions[mask.to_numpy()]
        )

        rf_metrics = calculate_metrics(
            actual,
            rf_predictions,
        )

        crop_metrics = calculate_metrics(
            actual,
            crop_predictions,
        )

        row = {
            "crop": crop,
            "records": int(mask.sum()),
            "actual_mean_yield": float(np.mean(actual)),
            "actual_std_yield": float(np.std(actual)),
            "rf_MAE": rf_metrics["MAE_kg_ha"],
            "rf_RMSE": rf_metrics["RMSE_kg_ha"],
            "rf_R2": rf_metrics["R2"],
            "rf_MAPE_percent": rf_metrics["MAPE_percent"],
            "rf_WAPE_percent": rf_metrics["WAPE_percent"],
            "crop_average_MAE": crop_metrics["MAE_kg_ha"],
            "crop_average_R2": crop_metrics["R2"],
        }

        results.append(row)

    results_df = pd.DataFrame(results)

    results_df.to_csv(
        REPORT_DIR / "crop_performance_diagnostics.csv",
        index=False,
    )

    print("\nCROP-SPECIFIC DIAGNOSTICS")
    print("=" * 100)

    print(
        results_df.round(3).to_string(index=False)
    )

    return results_df


# ============================================================
# 7. CREATE PREDICTION ERROR REPORT
# ============================================================

def create_error_report(
    X_test,
    y_test,
    predictions,
):

    print("\nCreating prediction error report...")

    report = pd.DataFrame({
        "crop": X_test["crop"].reset_index(drop=True),
        "actual_yield": y_test.reset_index(drop=True),
        "predicted_yield": predictions,
    })

    report["prediction_error"] = (
        report["actual_yield"]
        - report["predicted_yield"]
    )

    report["absolute_error"] = (
        report["prediction_error"].abs()
    )

    report["absolute_percentage_error"] = (
        report["absolute_error"]
        / report["actual_yield"].abs()
    ) * 100

    report["absolute_percentage_error"] = (
        report["absolute_percentage_error"].replace(
            [np.inf, -np.inf],
            np.nan,
        )
    )

    report.to_csv(
        REPORT_DIR / "prediction_error_analysis.csv",
        index=False,
    )

    print("Saved prediction_error_analysis.csv")

    return report


# ============================================================
# 8. GENERATE DIAGNOSTIC CHARTS
# ============================================================

def generate_charts(
    y_test,
    predictions,
    error_report,
):

    print("\nGenerating diagnostic charts...")

    CHART_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    actual = np.asarray(y_test)
    residuals = actual - predictions

    # --------------------------------------------------------
    # Chart 1: Actual vs Predicted
    # --------------------------------------------------------

    plt.figure(figsize=(9, 7))

    plt.scatter(
        actual,
        predictions,
        alpha=0.45,
    )

    lower = min(actual.min(), predictions.min())
    upper = max(actual.max(), predictions.max())

    plt.plot(
        [lower, upper],
        [lower, upper],
        linestyle="--",
    )

    plt.xlabel("Actual Yield (kg/ha)")
    plt.ylabel("Predicted Yield (kg/ha)")
    plt.title("Random Forest: Actual vs Predicted Yield")

    plt.tight_layout()

    plt.savefig(
        CHART_DIR / "actual_vs_predicted.png",
        dpi=150,
    )

    plt.close()

    # --------------------------------------------------------
    # Chart 2: Residual Distribution
    # --------------------------------------------------------

    plt.figure(figsize=(9, 6))

    plt.hist(
        residuals,
        bins=40,
        edgecolor="black",
    )

    plt.xlabel("Prediction Error (kg/ha)")
    plt.ylabel("Frequency")
    plt.title("Random Forest Residual Distribution")

    plt.tight_layout()

    plt.savefig(
        CHART_DIR / "residual_distribution.png",
        dpi=150,
    )

    plt.close()

    # --------------------------------------------------------
    # Chart 3: Absolute Error by Crop
    # --------------------------------------------------------

    plt.figure(figsize=(12, 7))

    crop_order = (
        error_report
        .groupby("crop")["absolute_error"]
        .mean()
        .sort_values()
        .index
    )

    error_report.boxplot(
        column="absolute_error",
        by="crop",
        grid=False,
        rot=45,
        figsize=(12, 7),
    )

    plt.title("Random Forest Absolute Prediction Error by Crop")
    plt.suptitle("")
    plt.xlabel("Crop")
    plt.ylabel("Absolute Error (kg/ha)")

    plt.tight_layout()

    plt.savefig(
        CHART_DIR / "absolute_error_by_crop.png",
        dpi=150,
    )

    plt.close()

    print("Saved diagnostic charts:")
    print("- actual_vs_predicted.png")
    print("- residual_distribution.png")
    print("- absolute_error_by_crop.png")


# ============================================================
# 9. MAIN EXECUTION
# ============================================================

def main():

    print(
        "\nStarting LyephAgric AI model performance diagnostics..."
    )

    REPORT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    (
        X_train,
        X_test,
        y_train,
        y_test,
        rf_predictions,
    ) = load_data()

    crop_predictions = build_crop_average_baseline(
        X_train,
        y_train,
        X_test,
    )

    compare_models(
        y_train,
        y_test,
        rf_predictions,
        crop_predictions,
    )

    evaluate_crops(
        X_test,
        y_test,
        rf_predictions,
        crop_predictions,
    )

    error_report = create_error_report(
        X_test,
        y_test,
        rf_predictions,
    )

    generate_charts(
        y_test,
        rf_predictions,
        error_report,
    )

    print("\n" + "=" * 60)
    print("MODEL PERFORMANCE DIAGNOSTICS COMPLETED")
    print("=" * 60)

    print(f"\nReports: {REPORT_DIR}")
    print(f"Charts: {CHART_DIR}")


if __name__ == "__main__":
    main()