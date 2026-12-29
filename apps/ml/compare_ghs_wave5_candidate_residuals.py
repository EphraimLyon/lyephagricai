from pathlib import Path

import numpy as np
import pandas as pd

BASE = Path("apps/ml/models/ghs_wave5/target_transform_experiment")
SOURCE = BASE / "target_transform_predictions.csv"
OUTPUT = BASE / "candidate_error_by_yield_group.csv"

df = pd.read_csv(SOURCE)

# Use identical yield bands for every model.
df["yield_group"] = pd.qcut(
    df["actual_yield_kg_ha"],
    q=4,
    duplicates="drop",
)

df["error"] = (
    df["predicted_yield_kg_ha"] - df["actual_yield_kg_ha"]
)
df["absolute_error"] = df["error"].abs()
df["relative_error"] = (
    df["absolute_error"] / df["actual_yield_kg_ha"].abs().clip(lower=1e-9)
)

rows = []

for (model, group), part in df.groupby(
    ["model", "yield_group"], observed=True
):
    rows.append({
        "model": model,
        "yield_group": str(group),
        "n": len(part),
        "mean_actual_yield": part["actual_yield_kg_ha"].mean(),
        "mae_kg_ha": part["absolute_error"].mean(),
        "rmse_kg_ha": np.sqrt(np.mean(part["error"] ** 2)),
        "mean_error_kg_ha": part["error"].mean(),
        "within_25_percent": (part["relative_error"] <= 0.25).mean(),
        "within_50_percent": (part["relative_error"] <= 0.50).mean(),
    })

result = pd.DataFrame(rows)
result.to_csv(OUTPUT, index=False)

focus = result[
    result["model"].isin([
        "RF_leaf_2",
        "RF_leaf_4",
        "RF_log_target",
        "ExtraTrees_leaf_2",
        "MedianBaseline",
    ])
]

print("\nERROR BY ACTUAL YIELD GROUP")
print(focus.to_string(index=False))

print("\nOVERALL CANDIDATE COMPARISON")
overall = df.groupby("model").agg(
    observations=("actual_yield_kg_ha", "size"),
    MAE=("absolute_error", "mean"),
    mean_error=("error", "mean"),
    within_25_percent=("relative_error", lambda x: (x <= 0.25).mean()),
    within_50_percent=("relative_error", lambda x: (x <= 0.50).mean()),
).sort_values("MAE")

print(overall.to_string())

print(f"\nSaved: {OUTPUT}")
