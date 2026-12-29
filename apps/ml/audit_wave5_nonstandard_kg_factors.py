from pathlib import Path
import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

DATASETS = {
    "field": {
        "file": "secta3i_harvestw5.dta",
        "unit": "sa3iq9b",
        "size": "sa3iq9c",
        "factor": "sa3iq9_conv",
        "quantity": "sa3iq9a",
        "extra": ["sa3iq3", "sa3iq9d"],
    },
    "tree": {
        "file": "secta3iii_harvestw5.dta",
        "unit": "sa3iiiq23b",
        "size": "sa3iiiq23c",
        "factor": "sa3iiiq23_conv",
        "quantity": "sa3iiiq23a",
        "extra": ["sa3iiiq17"],
    },
    "disposition": {
        "file": "secta3ii_harvestw5.dta",
        "unit": "sa3iiq3b",
        "size": "sa3iiq3c",
        "factor": "sa3iiq1_conv",
        "quantity": "sa3iiq1a",
        "extra": [],
    },
}

def main():
    for name, config in DATASETS.items():
        print("\n" + "=" * 100)
        print("DATASET:", name)
        print("=" * 100)

        path = BASE / config["file"]
        df, meta = pyreadstat.read_dta(str(path))

        unit = config["unit"]
        size = config["size"]
        factor = config["factor"]
        quantity = config["quantity"]

        columns = [
            c for c in [
                "zone", "state", "lga", "ea", "hhid",
                "plotid", "cropcode",
                quantity, unit, size, factor,
                *config["extra"],
            ]
            if c in df.columns
        ]

        for col in [unit, size, factor, quantity]:
            if col in df.columns:
                df[col] = pd.to_numeric(df[col], errors="coerce")

        metric = df[df[unit].isin([1, 2, 3, 4])].copy()

        print("Metric-unit records:", len(metric))
        print("Records with factors:", metric[factor].notna().sum())

        print("\nFactor distribution by unit:")
        print(
            metric.groupby(unit, dropna=False)[factor]
            .agg(["count", "nunique", "min", "median", "max"])
            .to_string()
        )

        # Focus on kilogram records with a factor other than 1.
        unusual = metric[
            metric[unit].eq(1)
            & metric[factor].notna()
            & (metric[factor] - 1).abs().gt(1e-9)
        ].copy()

        print("\nKilogram records with factor other than 1:")
        print("Count:", len(unusual))

        if unusual.empty:
            print("None.")
            continue

        crop_labels = (meta.variable_value_labels or {}).get("cropcode", {})
        unit_labels = (meta.variable_value_labels or {}).get(unit, {})
        size_labels = (meta.variable_value_labels or {}).get(size, {})

        unusual["crop_label"] = unusual["cropcode"].map(crop_labels)
        unusual["unit_label"] = unusual[unit].map(unit_labels)
        unusual["size_label"] = unusual[size].map(size_labels)

        display_columns = [
            c for c in [
                "zone", "state", "lga", "ea", "hhid",
                "plotid", "cropcode", "crop_label",
                quantity, unit, "unit_label",
                size, "size_label", factor,
                *config["extra"],
            ]
            if c in unusual.columns
        ]

        print("\nDetailed unusual records:")
        print(
            unusual[display_columns]
            .sort_values(["cropcode", factor], na_position="last")
            .to_string(index=False)
        )

        print("\nUnusual factors grouped by crop:")
        print(
            unusual.groupby(["cropcode", "crop_label"], dropna=False)
            .agg(
                records=(factor, "size"),
                factors=(factor, lambda x: sorted(x.unique())),
                quantity_min=(quantity, "min"),
                quantity_max=(quantity, "max"),
            )
            .to_string()
        )

if __name__ == "__main__":
    main()
