
from pathlib import Path

import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns


# ==================================================
# 1. PROJECT PATHS
# ==================================================

PROJECT_ROOT = Path(__file__).resolve().parents[4]

DATASET_PATH = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "data"
    / "raw"
    / "crop_yield_synthetic.csv"
)

REPORT_DIR = PROJECT_ROOT / "apps" / "ml" / "reports" / "eda"
CHART_DIR = REPORT_DIR / "charts"

REPORT_DIR.mkdir(parents=True, exist_ok=True)
CHART_DIR.mkdir(parents=True, exist_ok=True)


# ==================================================
# 2. LOAD DATASET
# ==================================================

print("\nLYEPHAGRIC AI - DATASET VALIDATION")
print("=" * 60)

if not DATASET_PATH.exists():
    raise FileNotFoundError(
        f"Dataset not found: {DATASET_PATH}"
    )

df = pd.read_csv(DATASET_PATH)

if df.empty:
    raise ValueError("The dataset is empty.")

print(f"\nDataset loaded: {DATASET_PATH}")
print(f"Rows: {df.shape[0]}")
print(f"Columns: {df.shape[1]}")


# ==================================================
# 3. EXPECTED COLUMNS
# ==================================================

expected_columns = [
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

missing_columns = [
    column
    for column in expected_columns
    if column not in df.columns
]

extra_columns = [
    column
    for column in df.columns
    if column not in expected_columns
]

print("\nCOLUMN VALIDATION")
print("-" * 60)

print("Missing expected columns:", missing_columns or "None")
print("Additional columns:", extra_columns or "None")

if missing_columns:
    raise ValueError(
        f"Dataset is missing required columns: {missing_columns}"
    )


# ==================================================
# 4. DATA TYPES
# ==================================================

print("\nDATA TYPES")
print("-" * 60)
print(df.dtypes.to_string())


# ==================================================
# 5. MISSING VALUES
# ==================================================

missing_values = df.isnull().sum()

missing_report = pd.DataFrame({
    "column": missing_values.index,
    "missing_count": missing_values.values,
    "missing_percentage": (
        missing_values.values / len(df) * 100
    ).round(2),
})

print("\nMISSING VALUES")
print("-" * 60)
print(missing_report.to_string(index=False))

missing_report.to_csv(
    REPORT_DIR / "missing_values.csv",
    index=False
)


# ==================================================
# 6. DUPLICATE RECORDS
# ==================================================

duplicate_count = int(df.duplicated().sum())

duplicate_id_count = int(
    df["record_id"].duplicated().sum()
)

print("\nDUPLICATE CHECK")
print("-" * 60)

print("Duplicate rows:", duplicate_count)
print("Duplicate record IDs:", duplicate_id_count)


# ==================================================
# 7. NUMERICAL SUMMARY
# ==================================================

numeric_df = df.select_dtypes(include=np.number)

print("\nNUMERICAL SUMMARY")
print("-" * 60)

print(numeric_df.describe().round(2).to_string())

numeric_df.describe().round(2).to_csv(
    REPORT_DIR / "numerical_summary.csv"
)


# ==================================================
# 8. BASIC DOMAIN VALIDATION
# ==================================================

invalid_checks = {}

range_checks = {
    "farm_size_ha": (0, None),
    "soil_ph": (0, 14),
    "organic_matter_pct": (0, None),
    "annual_rainfall_mm": (0, None),
    "mean_temperature_c": (-5, 60),
    "fertilizer_n_kg_ha": (0, None),
    "fertilizer_p_kg_ha": (0, None),
    "fertilizer_k_kg_ha": (0, None),
    "planting_material_rate": (0, None),
    "pest_pressure_score": (0, 10),
    "disease_pressure_score": (0, 10),
    "planting_month": (1, 12),
    "yield_kg_per_hectare": (0, None),
    "total_yield_kg": (0, None),
}

for column, (minimum, maximum) in range_checks.items():

    if column not in df.columns:
        continue

    values = pd.to_numeric(
        df[column],
        errors="coerce"
    )

    invalid = values.isna()

    if minimum is not None:
        invalid |= values < minimum

    if maximum is not None:
        invalid |= values > maximum

    invalid_checks[column] = int(invalid.sum())


# ==================================================
# 9. PLANTING MATERIAL VALIDATION
# ==================================================

# These mappings must agree with the crop profiles
# in generate_dataset.py.

expected_planting_material = {
    "Maize": ("Seed", "kg/ha"),
    "Rice": ("Seed", "kg/ha"),
    "Cassava": ("Stem cuttings", "cuttings/ha"),
    "Yam": ("Tuber setts", "kg/ha"),
    "Tomato": ("Seed", "kg/ha"),
    "Soybean": ("Seed", "kg/ha"),
    "Groundnut": ("Seed", "kg/ha"),
    "Cowpea": ("Seed", "kg/ha"),
    "Sorghum": ("Seed", "kg/ha"),
    "Millet": ("Seed", "kg/ha"),
}

planting_material_mismatch = pd.Series(
    False,
    index=df.index
)

for crop, (expected_type, expected_unit) in (
    expected_planting_material.items()
):

    crop_mask = df["crop"] == crop

    mismatch = (
        (
            df["planting_material_type"] != expected_type
        )
        |
        (
            df["planting_material_unit"] != expected_unit
        )
    )

    planting_material_mismatch |= (
        crop_mask & mismatch
    )

# Detect crops that do not have a defined planting profile.
unknown_crop_count = int(
    (~df["crop"].isin(expected_planting_material)).sum()
)

invalid_checks["planting_material_mapping"] = int(
    planting_material_mismatch.sum()
)

invalid_checks["unknown_crop"] = unknown_crop_count

# Planting material rates must be greater than zero.
planting_rates = pd.to_numeric(
    df["planting_material_rate"],
    errors="coerce"
)

invalid_checks["planting_material_rate_positive"] = int(
    (planting_rates.isna() | (planting_rates <= 0)).sum()
)


print("\nPLANTING MATERIAL VALIDATION")
print("-" * 60)

print(
    "Incorrect crop/material combinations:",
    invalid_checks["planting_material_mapping"]
)

print(
    "Unknown crops:",
    invalid_checks["unknown_crop"]
)

print(
    "Invalid planting material rates:",
    invalid_checks["planting_material_rate_positive"]
)


planting_material_summary = (
    df[
        [
            "crop",
            "planting_material_type",
            "planting_material_unit",
        ]
    ]
    .drop_duplicates()
    .sort_values("crop")
)

print("\nPLANTING MATERIAL BY CROP")
print("-" * 60)

print(
    planting_material_summary.to_string(index=False)
)

planting_material_summary.to_csv(
    REPORT_DIR / "planting_material_by_crop.csv",
    index=False
)


# ==================================================
# 10. DOMAIN VALIDATION REPORT
# ==================================================

print("\nDOMAIN VALIDATION")
print("-" * 60)

for column, count in invalid_checks.items():
    print(f"{column}: {count} invalid values")

pd.DataFrame(
    list(invalid_checks.items()),
    columns=["column", "invalid_count"]
).to_csv(
    REPORT_DIR / "domain_validation.csv",
    index=False
)


# ==================================================
# 11. CROP DISTRIBUTION
# ==================================================

if "crop" in df.columns:

    crop_distribution = df["crop"].value_counts()

    print("\nCROP DISTRIBUTION")
    print("-" * 60)

    print(crop_distribution.to_string())

    crop_distribution.to_csv(
        REPORT_DIR / "crop_distribution.csv"
    )

    plt.figure(figsize=(11, 6))

    sns.countplot(
        data=df,
        y="crop",
        order=crop_distribution.index
    )

    plt.title("Distribution of Crop Records")
    plt.xlabel("Number of Records")
    plt.ylabel("Crop")

    plt.tight_layout()

    plt.savefig(
        CHART_DIR / "crop_distribution.png",
        dpi=150
    )

    plt.close()


# ==================================================
# 12. YIELD STATISTICS BY CROP
# ==================================================

if {
    "crop",
    "yield_kg_per_hectare"
}.issubset(df.columns):

    yield_by_crop = (
        df.groupby("crop")["yield_kg_per_hectare"]
        .agg([
            "count",
            "mean",
            "median",
            "min",
            "max",
            "std"
        ])
        .round(2)
    )

    print("\nYIELD STATISTICS BY CROP")
    print("-" * 60)

    print(yield_by_crop.to_string())

    yield_by_crop.to_csv(
        REPORT_DIR / "yield_statistics_by_crop.csv"
    )

    plt.figure(figsize=(12, 7))

    sns.boxplot(
        data=df,
        x="yield_kg_per_hectare",
        y="crop"
    )

    plt.title("Yield Distribution by Crop")
    plt.xlabel("Yield (kg per hectare)")
    plt.ylabel("Crop")

    plt.tight_layout()

    plt.savefig(
        CHART_DIR / "yield_by_crop.png",
        dpi=150
    )

    plt.close()


# ==================================================
# 13. CORRELATION ANALYSIS
# ==================================================

if len(numeric_df.columns) >= 2:

    correlation = numeric_df.corr()

    print("\nCORRELATION WITH CROP YIELD")
    print("-" * 60)

    if "yield_kg_per_hectare" in correlation.columns:

        target_correlation = (
            correlation["yield_kg_per_hectare"]
            .sort_values(ascending=False)
        )

        print(
            target_correlation.round(3).to_string()
        )

        target_correlation.to_csv(
            REPORT_DIR / "yield_correlations.csv"
        )

    plt.figure(figsize=(15, 11))

    sns.heatmap(
        correlation,
        annot=True,
        fmt=".2f",
        cmap="coolwarm",
        center=0
    )

    plt.title("Numerical Feature Correlation Matrix")

    plt.tight_layout()

    plt.savefig(
        CHART_DIR / "correlation_matrix.png",
        dpi=150
    )

    plt.close()


# ==================================================
# 14. YIELD DISTRIBUTION
# ==================================================

if "yield_kg_per_hectare" in df.columns:

    plt.figure(figsize=(10, 6))

    sns.histplot(
        df["yield_kg_per_hectare"].dropna(),
        bins=40,
        kde=True
    )

    plt.title("Crop Yield Distribution")
    plt.xlabel("Yield (kg per hectare)")
    plt.ylabel("Frequency")

    plt.tight_layout()

    plt.savefig(
        CHART_DIR / "yield_distribution.png",
        dpi=150
    )

    plt.close()


# ==================================================
# 15. GENERATE VALIDATION SUMMARY
# ==================================================

summary = [
    "LYEPHAGRIC AI DATASET VALIDATION SUMMARY",
    "=" * 60,
    f"Total records: {len(df)}",
    f"Total columns: {len(df.columns)}",
    f"Missing values: {int(df.isnull().sum().sum())}",
    f"Duplicate rows: {duplicate_count}",
    f"Duplicate record IDs: {duplicate_id_count}",
    f"Missing expected columns: {missing_columns}",
    f"Unexpected columns: {extra_columns}",
    "",
    "DOMAIN VALIDATION:",
]

for column, count in invalid_checks.items():
    summary.append(
        f"{column}: {count} invalid values"
    )

summary.extend([
    "",
    "NOTE:",
    "This is synthetic data generated using simulated assumptions.",
    "Statistical relationships are not proof of real-world causation.",
    "Planting material rates use crop-specific units.",
    "The rates require validation against reliable agronomic data.",
    "total_yield_kg is derived from yield and farm size.",
    "Do not use total_yield_kg as a model feature when predicting",
    "yield_kg_per_hectare because it would cause target leakage.",
])

summary_text = "\n".join(summary)

(REPORT_DIR / "validation_summary.txt").write_text(
    summary_text,
    encoding="utf-8"
)

print("\n" + "=" * 60)
print("DATASET VALIDATION COMPLETED")
print("=" * 60)

print(summary_text)

print(f"\nReports saved to: {REPORT_DIR}")
print(f"Charts saved to: {CHART_DIR}")
