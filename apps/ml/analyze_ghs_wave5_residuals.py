from pathlib import Path
import json

import numpy as np
import pandas as pd
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score


SOURCE = Path(
    "apps/ml/models/ghs_wave5/grouped_validation/"
    "household_grouped_predictions.csv"
)

OUTPUT = Path("apps/ml/models/ghs_wave5/residual_analysis")
OUTPUT.mkdir(parents=True, exist_ok=True)

ACTUAL = "actual_yield_kg_ha"

MODELS = [
    "RandomForest",
    "ExtraTrees",
    "Ridge",
    "MedianBaseline",
]


def main():
    if not SOURCE.exists():
        raise FileNotFoundError(f"Missing grouped predictions: {SOURCE}")

    df = pd.read_csv(SOURCE)

    required = [ACTUAL] + [f"{m}_prediction" for m in MODELS]
    missing = [c for c in required if c not in df.columns]

    if missing:
        raise ValueError(f"Missing prediction columns: {missing}")

    actual = pd.to_numeric(df[ACTUAL], errors="coerce")
    if actual.isna().any():
        raise ValueError("Actual yield contains missing values.")

    metric_rows = []
    strata_rows = []
    error_frames = []

    yield_groups = pd.qcut(
        actual,
        q=4,
        duplicates="drop",
    )

    for model in MODELS:
        prediction_column = f"{model}_prediction"
        predicted = pd.to_numeric(df[prediction_column], errors="coerce")

        if predicted.isna().any():
            raise ValueError(f"{model} contains missing predictions.")

        residual = predicted - actual
        absolute_error = residual.abs()

        metric_rows.append({
            "model": model,
            "observations": len(actual),
            "mae_kg_ha": float(mean_absolute_error(actual, predicted)),
            "rmse_kg_ha": float(
                np.sqrt(mean_squared_error(actual, predicted))
            ),
            "r2": float(r2_score(actual, predicted)),
            "mean_error_kg_ha": float(residual.mean()),
            "median_error_kg_ha": float(residual.median()),
            "median_absolute_error_kg_ha": float(absolute_error.median()),
            "p90_absolute_error_kg_ha": float(
                absolute_error.quantile(0.90)
            ),
            "within_25_percent": float(
                (absolute_error / actual <= 0.25).mean()
            ),
            "within_50_percent": float(
                (absolute_error / actual <= 0.50).mean()
            ),
        })

        frame = pd.DataFrame({
            "actual_yield_kg_ha": actual,
            "predicted_yield_kg_ha": predicted,
            "residual_prediction_minus_actual": residual,
            "absolute_error_kg_ha": absolute_error,
            "yield_group": yield_groups.astype(str),
            "model": model,
        })

        for group, subset in frame.groupby("yield_group", observed=True):
            strata_rows.append({
                "model": model,
                "actual_yield_group": str(group),
                "observations": len(subset),
                "mean_actual_kg_ha": float(
                    subset["actual_yield_kg_ha"].mean()
                ),
                "mae_kg_ha": float(
                    subset["absolute_error_kg_ha"].mean()
                ),
                "mean_error_kg_ha": float(
                    subset["residual_prediction_minus_actual"].mean()
                ),
            })

        frame["household_group"] = (
            df["household_group"].to_numpy()
            if "household_group" in df.columns
            else "unavailable"
        )

        error_frames.append(
            frame.nlargest(10, "absolute_error_kg_ha")
        )

    metrics = pd.DataFrame(metric_rows).sort_values("mae_kg_ha")
    strata = pd.DataFrame(strata_rows)
    worst_errors = pd.concat(error_frames, ignore_index=True)

    metrics.to_csv(OUTPUT / "residual_metrics.csv", index=False)
    strata.to_csv(OUTPUT / "error_by_yield_group.csv", index=False)
    worst_errors.to_csv(OUTPUT / "largest_prediction_errors.csv", index=False)

    report = {
        "source": str(SOURCE),
        "observations": int(len(df)),
        "residual_definition": "prediction minus actual",
        "models": metric_rows,
        "interpretation_notes": [
            "Positive mean error indicates overprediction.",
            "Negative mean error indicates underprediction.",
            "Percentage error summaries are not substitutes for MAE or RMSE.",
            "Yield groups are based on actual-yield quartiles.",
            "The largest errors are diagnostic records, not automatically invalid observations.",
        ],
    }

    with open(OUTPUT / "residual_analysis_report.json", "w") as f:
        json.dump(report, f, indent=2)

    print("\nRESIDUAL METRICS")
    print(metrics.to_string(index=False))

    print("\nERROR BY ACTUAL-YIELD GROUP")
    print(strata.to_string(index=False))

    print(f"\nSaved residual analysis to: {OUTPUT}")


if __name__ == "__main__":
    main()
