from pathlib import Path
import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

DATASETS = {
    "tree": (
        "secta3iii_harvestw5.dta",
        "sa3iiiq23b", "sa3iiiq23c", "sa3iiiq23_conv",
    ),
    "field": (
        "secta3i_harvestw5.dta",
        "sa3iq9b", "sa3iq9c", "sa3iq9_conv",
    ),
    "disposition": (
        "secta3ii_harvestw5.dta",
        "sa3iiq3b", "sa3iiq3c", "sa3iiq1_conv",
    ),
}

METRIC_UNITS = {
    1: "KG",
    2: "GRAM",
    3: "LITRE",
    4: "CENTILITRE",
}

def main():
    for name, (filename, unit_col, size_col, factor_col) in DATASETS.items():
        print("\n" + "=" * 85)
        print("DATASET:", name)
        print("=" * 85)

        df, meta = pyreadstat.read_dta(str(BASE / filename))

        unit_labels = (meta.variable_value_labels or {}).get(unit_col, {})
        size_labels = (meta.variable_value_labels or {}).get(size_col, {})

        print("\nUnit labels:")
        for code, label in unit_labels.items():
            if code in METRIC_UNITS:
                print(f"  {code}: {label}")

        print("\nMetric-unit factor records:")

        df[unit_col] = pd.to_numeric(df[unit_col], errors="coerce")
        df[size_col] = pd.to_numeric(df[size_col], errors="coerce")
        df[factor_col] = pd.to_numeric(df[factor_col], errors="coerce")

        subset = df[df[unit_col].isin(METRIC_UNITS)].copy()

        if subset.empty:
            print("No records found.")
            continue

        summary = (
            subset.groupby([unit_col, size_col], dropna=False)
            .agg(
                records=(factor_col, "size"),
                factors_present=(factor_col, "count"),
                factor_min=(factor_col, "min"),
                factor_median=(factor_col, "median"),
                factor_max=(factor_col, "max"),
            )
            .reset_index()
        )

        for _, row in summary.iterrows():
            unit = int(row[unit_col])
            size = row[size_col]
            size_label = size_labels.get(size, "Unknown") if pd.notna(size) else "No size"

            print(
                f"\nUnit {unit} ({METRIC_UNITS[unit]})"
                f" | Size: {size_label}"
                f" | Records: {int(row['records'])}"
                f" | Factors present: {int(row['factors_present'])}"
                f" | Min: {row['factor_min']}"
                f" | Median: {row['factor_median']}"
                f" | Max: {row['factor_max']}"
            )

        print("\nSample records:")
        print(
            subset[
                ["zone", "cropcode", unit_col, size_col, factor_col]
            ].head(15).to_string(index=False)
        )

if __name__ == "__main__":
    main()
