from pathlib import Path
import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

DATASETS = {
    "tree_crop_harvest": (
        "secta3iii_harvestw5.dta",
        ["sa3iiiq23a", "sa3iiiq23b", "sa3iiiq23c",
         "sa3iiiq23_conv"],
    ),
    "field_crop_harvest": (
        "secta3i_harvestw5.dta",
        ["sa3iq9a", "sa3iq9b", "sa3iq9c",
         "sa3iq9_conv"],
    ),
    "crop_disposition": (
        "secta3ii_harvestw5.dta",
        ["sa3iiq3a", "sa3iiq3b", "sa3iiq3c",
         "sa3iiq1_conv"],
    ),
    "agricultural_inputs": (
        "secta11c2_harvestw5.dta",
        [
            "s11c2q2a", "s11c2q2b", "s11c2q2_conv",
            "s11c2q4a", "s11c2q4b", "s11c2q4_conv",
            "s11c2q7a", "s11c2q7b", "s11c2q7a_conv",
            "s11c2q11a", "s11c2q11b", "s11c2q11a_conv",
        ],
    ),
}

def describe_factor(df, factor):
    if factor not in df.columns:
        print(f"  {factor}: NOT FOUND")
        return

    values = pd.to_numeric(df[factor], errors="coerce")
    valid = values.dropna()

    print(f"\n  FACTOR: {factor}")
    print("  Present:", len(valid))
    print("  Missing:", int(values.isna().sum()))

    if len(valid):
        print("  Unique values:", int(valid.nunique()))
        print("  Min:", valid.min())
        print("  Median:", valid.median())
        print("  Max:", valid.max())
        print("  Most frequent:")
        print(valid.value_counts().head(12).to_string())

def main():
    for name, (filename, requested) in DATASETS.items():
        path = BASE / filename

        print("\n" + "=" * 90)
        print("DATASET:", name)
        print("FILE:", filename)
        print("=" * 90)

        df, meta = pyreadstat.read_dta(str(path))

        print("Rows:", len(df))

        labels = meta.column_names_to_labels or {}

        available = [c for c in requested if c in df.columns]

        for column in available:
            print(f"\n{column}: {labels.get(column, '')}")

        for column in available:
            if "conv" in column.lower():
                describe_factor(df, column)

        print("\nAVAILABLE IDENTIFIERS / RELATED FIELDS:")

        for column in df.columns:
            label = labels.get(column, "")
            text = f"{column} {label}".lower()

            if any(term in text for term in [
                "crop code", "cropcode", "item code",
                "quantity", "(unit)", "(size)",
                "conversion factor", "zone",
            ]):
                print(f"  {column}: {label}")

        print("\nSAMPLE RECORDS:")
        sample_columns = [
            c for c in [
                "zone", "state", "cropcode",
                "itemcode", "item_code",
                *requested,
            ]
            if c in df.columns
        ]

        print(df[sample_columns].head(8).to_string(index=False))

if __name__ == "__main__":
    main()
