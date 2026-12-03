
from pathlib import Path
import warnings

import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns


# ---------------------------------------------------------
# 1. PROJECT PATHS AND SETTINGS
# ---------------------------------------------------------

PROJECT_ROOT = Path(__file__).resolve().parents[4]

DATASET_PATH = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "data"
    / "raw"
    / "crop_yield_synthetic.csv"
)

REPORT_DIR = (
    PROJECT_ROOT
    / "apps"
    / "ml"
    / "reports"
    / "eda"
    / "deep_analysis"
)

CHART_DIR = REPORT_DIR / "charts"

TARGET = "yield_kg_per_hectare"

# Exclude total_yield_kg because it is derived from the target.
# Exclude planting_material_rate because its units differ by crop.
NUMERIC_FEATURES = [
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
    "planting_month",
]

sns.set_theme(style="whitegrid")
warnings.filterwarnings("ignore", category=FutureWarning)


# ---------------------------------------------------------
# 2. PREPARE OUTPUT DIRECTORIES
# ---------------------------------------------------------

def create_output_directories():
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    CHART_DIR.mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------
# 3. LOAD DATASET
# ---------------------------------------------------------

def load_dataset():
    if not DATASET_PATH.exists():
        raise FileNotFoundError(
            f"Dataset not found: {DATASET_PATH}\n"
            "Run generate_dataset.py first."
        )

    df = pd.read_csv(DATASET_PATH)

    required_columns = [
        "crop",
        "state",
        "agroecological_zone",
        "soil_type",
        "irrigation",
        "weed_control",
        "planting_material_type",
        "planting_material_rate",
        "planting_material_unit",
        TARGET,
    ]

    missing = [
        column
        for column in required_columns
        if column not in df.columns
    ]

    if missing:
        raise ValueError(
            f"Dataset is missing required columns: {missing}"
        )

    print("\nDataset loaded successfully.")
    print(f"Rows: {len(df):,}")
    print(f"Columns: {len(df.columns)}")

    return df


# ---------------------------------------------------------
# 4. GENERAL DATASET SUMMARY
# ---------------------------------------------------------

def generate_general_summary(df):
    summary = {
        "number_of_records": len(df),
        "number_of_columns": len(df.columns),
        "number_of_crops": df["crop"].nunique(),
        "number_of_states": df["state"].nunique(),
        "number_of_agroecological_zones": (
            df["agroecological_zone"].nunique()
        ),
        "missing_values": int(df.isna().sum().sum()),
        "duplicate_records": int(df.duplicated().sum()),
        "average_yield_kg_per_hectare": (
            df[TARGET].mean()
        ),
        "median_yield_kg_per_hectare": (
            df[TARGET].median()
        ),
        "minimum_yield_kg_per_hectare": (
            df[TARGET].min()
        ),
        "maximum_yield_kg_per_hectare": (
            df[TARGET].max()
        ),
    }

    summary_df = pd.DataFrame(
        list(summary.items()),
        columns=["metric", "value"],
    )

    summary_df.to_csv(
        REPORT_DIR / "general_summary.csv",
        index=False,
    )

    return summary


# ---------------------------------------------------------
# 5. CROP YIELD DISTRIBUTION
# ---------------------------------------------------------

def analyze_crop_yield_distribution(df):
    crop_summary = (
        df.groupby("crop")[TARGET]
        .agg(
            record_count="count",
            mean_yield="mean",
            median_yield="median",
            standard_deviation="std",
            minimum_yield="min",
            maximum_yield="max",
        )
        .reset_index()
        .sort_values("mean_yield", ascending=False)
    )

    crop_summary.to_csv(
        REPORT_DIR / "yield_distribution_by_crop.csv",
        index=False,
    )

    crop_order = crop_summary["crop"].tolist()

    plt.figure(figsize=(14, 7))

    sns.boxplot(
        data=df,
        x="crop",
        y=TARGET,
        order=crop_order,
    )

    plt.title("Crop Yield Distribution by Crop")
    plt.xlabel("Crop")
    plt.ylabel("Yield (kg per hectare)")
    plt.xticks(rotation=40, ha="right")
    plt.tight_layout()

    plt.savefig(
        CHART_DIR / "crop_yield_boxplot.png",
        dpi=300,
    )
    plt.close()

    plt.figure(figsize=(14, 7))

    sns.histplot(
        data=df,
        x=TARGET,
        hue="crop",
        element="step",
        stat="density",
        common_norm=False,
        kde=True,
    )

    plt.title("Yield Distribution Across Crops")
    plt.xlabel("Yield (kg per hectare)")
    plt.ylabel("Density")
    plt.tight_layout()

    plt.savefig(
        CHART_DIR / "yield_distribution_by_crop.png",
        dpi=300,
    )
    plt.close()

    return crop_summary


# ---------------------------------------------------------
# 6. DETECT OUTLIERS WITHIN EACH CROP
# ---------------------------------------------------------

def detect_crop_outliers(df):
    """
    Uses the IQR method separately for each crop.

    This is important because crops naturally have
    different yield scales. A pooled IQR would be misleading.
    """

    outlier_frames = []

    for crop, group in df.groupby("crop"):
        q1 = group[TARGET].quantile(0.25)
        q3 = group[TARGET].quantile(0.75)

        iqr = q3 - q1

        lower_bound = q1 - (1.5 * iqr)
        upper_bound = q3 + (1.5 * iqr)

        crop_outliers = group[
            (group[TARGET] < lower_bound)
            | (group[TARGET] > upper_bound)
        ].copy()

        if not crop_outliers.empty:
            crop_outliers["outlier_crop"] = crop
            crop_outliers["lower_bound"] = lower_bound
            crop_outliers["upper_bound"] = upper_bound

            crop_outliers["outlier_direction"] = np.where(
                crop_outliers[TARGET] < lower_bound,
                "Below lower bound",
                "Above upper bound",
            )

            outlier_frames.append(crop_outliers)

    if outlier_frames:
        outliers = pd.concat(
            outlier_frames,
            ignore_index=True,
        )
    else:
        outliers = pd.DataFrame(
            columns=list(df.columns)
            + [
                "outlier_crop",
                "lower_bound",
                "upper_bound",
                "outlier_direction",
            ]
        )

    outliers.to_csv(
        REPORT_DIR / "crop_yield_outliers.csv",
        index=False,
    )

    outlier_summary = (
        outliers.groupby("outlier_crop")
        .size()
        .reset_index(name="outlier_count")
    )

    outlier_summary.to_csv(
        REPORT_DIR / "outlier_summary_by_crop.csv",
        index=False,
    )

    return outliers


# ---------------------------------------------------------
# 7. YIELD COMPARISONS BY CATEGORY
# ---------------------------------------------------------

def analyze_yield_by_category(df, column, filename):
    summary = (
        df.groupby(column, dropna=False)[TARGET]
        .agg(
            record_count="count",
            mean_yield="mean",
            median_yield="median",
            standard_deviation="std",
            minimum_yield="min",
            maximum_yield="max",
        )
        .reset_index()
        .sort_values("mean_yield", ascending=False)
    )

    summary.to_csv(
        REPORT_DIR / filename,
        index=False,
    )

    # Keep charts readable if there are many categories.
    chart_data = summary.head(20).copy()

    plt.figure(figsize=(12, 7))

    plt.bar(
        chart_data[column].astype(str),
        chart_data["mean_yield"],
    )

    plt.title(f"Average Yield by {column.replace('_', ' ').title()}")
    plt.xlabel(column.replace("_", " ").title())
    plt.ylabel("Average yield (kg per hectare)")
    plt.xticks(rotation=40, ha="right")
    plt.tight_layout()

    chart_name = Path(filename).stem + ".png"

    plt.savefig(
        CHART_DIR / chart_name,
        dpi=300,
    )
    plt.close()

    return summary


# ---------------------------------------------------------
# 8. RAINFALL, TEMPERATURE, SOIL AND FERTILIZER ANALYSIS
# ---------------------------------------------------------

def analyze_numerical_relationships(df):
    features = [
        "annual_rainfall_mm",
        "mean_temperature_c",
        "soil_ph",
        "organic_matter_pct",
        "fertilizer_n_kg_ha",
        "fertilizer_p_kg_ha",
        "fertilizer_k_kg_ha",
        "pest_pressure_score",
        "disease_pressure_score",
    ]

    correlation_records = []

    for feature in features:
        correlation_records.append({
            "feature": feature,
            "overall_pearson_correlation": (
                df[feature].corr(df[TARGET])
            ),
        })

        plt.figure(figsize=(10, 6))

        sns.scatterplot(
            data=df,
            x=feature,
            y=TARGET,
            hue="crop",
            alpha=0.55,
            s=35,
        )

        plt.title(
            f"{feature.replace('_', ' ').title()} vs Crop Yield"
        )
        plt.xlabel(feature.replace("_", " ").title())
        plt.ylabel("Yield (kg per hectare)")
        plt.legend(
            title="Crop",
            bbox_to_anchor=(1.02, 1),
            loc="upper left",
        )
        plt.tight_layout()

        plt.savefig(
            CHART_DIR / f"{feature}_vs_yield.png",
            dpi=300,
        )
        plt.close()

    correlation_df = pd.DataFrame(correlation_records)

    correlation_df.to_csv(
        REPORT_DIR / "overall_feature_yield_correlations.csv",
        index=False,
    )

    return correlation_df


# ---------------------------------------------------------
# 9. CROP-SPECIFIC CORRELATIONS
# ---------------------------------------------------------

def analyze_correlations_by_crop(df):
    """
    Calculates relationships within each crop so that
    different crop yield scales do not dominate the analysis.
    """

    features = [
        feature
        for feature in NUMERIC_FEATURES
        if feature in df.columns
    ]

    records = []

    for crop, group in df.groupby("crop"):
        for feature in features:
            correlation = group[feature].corr(group[TARGET])

            records.append({
                "crop": crop,
                "feature": feature,
                "pearson_correlation": correlation,
                "record_count": len(group),
            })

    result = pd.DataFrame(records)

    result.to_csv(
        REPORT_DIR / "correlations_by_crop.csv",
        index=False,
    )

    return result


# ---------------------------------------------------------
# 10. FEATURE CORRELATION AND MULTICOLLINEARITY
# ---------------------------------------------------------

def analyze_feature_correlations(df):
    """
    Excludes:
    - yield_kg_per_hectare: the target
    - total_yield_kg: derived from the target
    - planting_material_rate: mixed measurement units
    """

    features = [
        feature
        for feature in NUMERIC_FEATURES
        if feature in df.columns
    ]

    feature_data = df[features].copy()

    correlation_matrix = feature_data.corr(
        method="pearson"
    )

    correlation_matrix.to_csv(
        REPORT_DIR / "feature_correlation_matrix.csv"
    )

    plt.figure(figsize=(13, 10))

    sns.heatmap(
        correlation_matrix,
        annot=True,
        fmt=".2f",
        cmap="coolwarm",
        center=0,
        linewidths=0.5,
    )

    plt.title("Numerical Feature Correlation Matrix")
    plt.tight_layout()

    plt.savefig(
        CHART_DIR / "feature_correlation_heatmap.png",
        dpi=300,
    )
    plt.close()

    return correlation_matrix


# ---------------------------------------------------------
# 11. PLANTING MATERIAL ANALYSIS
# ---------------------------------------------------------

def analyze_planting_material(df):
    """
    Planting material rates are not pooled into one
    numerical comparison because their units differ.
    """

    summary = (
        df.groupby(
            [
                "crop",
                "planting_material_type",
                "planting_material_unit",
            ],
            dropna=False,
        )
        .agg(
            record_count=(TARGET, "count"),
            mean_rate=("planting_material_rate", "mean"),
            median_rate=("planting_material_rate", "median"),
            mean_yield=(TARGET, "mean"),
            median_yield=(TARGET, "median"),
        )
        .reset_index()
    )

    summary.to_csv(
        REPORT_DIR / "planting_material_analysis.csv",
        index=False,
    )

    return summary


# ---------------------------------------------------------
# 12. WRITE HUMAN-READABLE EDA REPORT
# ---------------------------------------------------------

def write_eda_report(
    df,
    general_summary,
    crop_summary,
    outliers,
    state_summary,
    zone_summary,
    soil_summary,
    irrigation_summary,
    weed_summary,
    correlation_summary,
):
    report_path = REPORT_DIR / "eda_findings.txt"

    lines = []

    lines.append("LYEPHAGRIC AI - EXPLORATORY DATA ANALYSIS")
    lines.append("=" * 60)
    lines.append("")

    lines.append("1. DATASET OVERVIEW")
    lines.append("-" * 60)

    for key, value in general_summary.items():
        if isinstance(value, float):
            lines.append(f"{key}: {value:,.2f}")
        else:
            lines.append(f"{key}: {value}")

    lines.append("")
    lines.append("2. AVERAGE YIELD BY CROP")
    lines.append("-" * 60)

    for _, row in crop_summary.iterrows():
        lines.append(
            f"{row['crop']}: "
            f"{row['mean_yield']:,.2f} kg/ha "
            f"(median: {row['median_yield']:,.2f} kg/ha)"
        )

    lines.append("")
    lines.append("3. CROP-SPECIFIC OUTLIERS")
    lines.append("-" * 60)
    lines.append(f"Total detected outlier records: {len(outliers)}")

    lines.append("")
    lines.append("4. AVERAGE YIELD BY STATE")
    lines.append("-" * 60)

    for _, row in state_summary.iterrows():
        lines.append(
            f"{row['state']}: "
            f"{row['mean_yield']:,.2f} kg/ha "
            f"({row['record_count']} records)"
        )

    lines.append("")
    lines.append("5. AVERAGE YIELD BY AGROECOLOGICAL ZONE")
    lines.append("-" * 60)

    for _, row in zone_summary.iterrows():
        lines.append(
            f"{row['agroecological_zone']}: "
            f"{row['mean_yield']:,.2f} kg/ha "
            f"({row['record_count']} records)"
        )

    lines.append("")
    lines.append("6. AVERAGE YIELD BY SOIL TYPE")
    lines.append("-" * 60)

    for _, row in soil_summary.iterrows():
        lines.append(
            f"{row['soil_type']}: "
            f"{row['mean_yield']:,.2f} kg/ha"
        )

    lines.append("")
    lines.append("7. AVERAGE YIELD BY IRRIGATION")
    lines.append("-" * 60)

    for _, row in irrigation_summary.iterrows():
        lines.append(
            f"{row['irrigation']}: "
            f"{row['mean_yield']:,.2f} kg/ha"
        )

    lines.append("")
    lines.append("8. AVERAGE YIELD BY WEED CONTROL")
    lines.append("-" * 60)

    for _, row in weed_summary.iterrows():
        lines.append(
            f"{row['weed_control']}: "
            f"{row['mean_yield']:,.2f} kg/ha"
        )

    lines.append("")
    lines.append("9. OVERALL FEATURE-YIELD CORRELATIONS")
    lines.append("-" * 60)

    for _, row in correlation_summary.iterrows():
        correlation = row["overall_pearson_correlation"]

        lines.append(
            f"{row['feature']}: {correlation:.4f}"
        )

    lines.append("")
    lines.append("10. IMPORTANT INTERPRETATION NOTES")
    lines.append("-" * 60)

    lines.append(
        "This dataset is synthetic. Its patterns are not "
        "evidence of real-world Nigerian agricultural relationships."
    )

    lines.append(
        "Correlation does not establish causation."
    )

    lines.append(
        "Yield comparisons across different crops must account "
        "for the different yield scales of those crops."
    )

    lines.append(
        "Outliers are flagged for investigation, not automatically "
        "removed. A high or low yield may be valid."
    )

    lines.append(
        "total_yield_kg must not be used as an input feature when "
        "predicting yield_kg_per_hectare."
    )

    lines.append(
        "planting_material_rate has mixed units and must not be "
        "treated as one directly comparable numerical feature."
    )

    lines.append(
        "Real agricultural data and agronomic validation are "
        "required before production recommendations are made."
    )

    report_path.write_text(
        "\n".join(lines),
        encoding="utf-8",
    )

    print(f"\nWritten report: {report_path}")


# ---------------------------------------------------------
# 13. MAIN EXECUTION
# ---------------------------------------------------------

def main():
    print("\nStarting LyephAgric AI exploratory data analysis...")

    create_output_directories()

    df = load_dataset()

    print("\nGenerating general summary...")
    general_summary = generate_general_summary(df)

    print("\nAnalyzing crop yield distributions...")
    crop_summary = analyze_crop_yield_distribution(df)

    print("\nDetecting crop-specific outliers...")
    outliers = detect_crop_outliers(df)

    print("\nAnalyzing yield by state...")
    state_summary = analyze_yield_by_category(
        df,
        "state",
        "yield_by_state.csv",
    )

    print("\nAnalyzing yield by agroecological zone...")
    zone_summary = analyze_yield_by_category(
        df,
        "agroecological_zone",
        "yield_by_agroecological_zone.csv",
    )

    print("\nAnalyzing yield by soil type...")
    soil_summary = analyze_yield_by_category(
        df,
        "soil_type",
        "yield_by_soil_type.csv",
    )

    print("\nAnalyzing yield by irrigation...")
    irrigation_summary = analyze_yield_by_category(
        df,
        "irrigation",
        "yield_by_irrigation.csv",
    )

    print("\nAnalyzing yield by weed control...")
    weed_summary = analyze_yield_by_category(
        df,
        "weed_control",
        "yield_by_weed_control.csv",
    )

    print("\nAnalyzing numerical relationships...")
    correlation_summary = analyze_numerical_relationships(df)

    print("\nCalculating crop-specific correlations...")
    analyze_correlations_by_crop(df)

    print("\nAnalyzing feature correlations...")
    analyze_feature_correlations(df)

    print("\nAnalyzing planting materials...")
    analyze_planting_material(df)

    print("\nWriting EDA report...")
    write_eda_report(
        df,
        general_summary,
        crop_summary,
        outliers,
        state_summary,
        zone_summary,
        soil_summary,
        irrigation_summary,
        weed_summary,
        correlation_summary,
    )

    print("\n" + "=" * 60)
    print("EXPLORATORY DATA ANALYSIS COMPLETED")
    print("=" * 60)

    print(f"\nReports saved to: {REPORT_DIR}")
    print(f"Charts saved to: {CHART_DIR}")


if __name__ == "__main__":
    main()
