from pathlib import Path
import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")
FILE = BASE / "secta3iii_harvestw5.dta"

df, meta = pyreadstat.read_dta(FILE)

cols = [
    "zone", "state", "lga", "sector", "ea", "hhid",
    "plotid", "cropcode", "sa3iiiq17",
    "sa3iiiq23a", "sa3iiiq23b", "sa3iiiq23c",
    "sa3iiiq23_conv", "sa3iiiq24"
]

available = [c for c in cols if c in df.columns]
d = df[available].copy()

print("=" * 90)
print("TREE CROP CONVERSION FACTOR RELATIONSHIP AUDIT")
print("=" * 90)

print("\nVARIABLE LABELS")
for col in available:
    print(f"{col}: {meta.column_names_to_labels.get(col, '')}")

print("\nVALUE LABELS")
for col in ["sa3iiiq17", "sa3iiiq23b", "sa3iiiq23c"]:
    labels = meta.variable_value_labels.get(col, {})
    print(f"\n{col}")
    for code, label in labels.items():
        print(f"  {code}: {label}")

harvested = d[d["sa3iiiq17"] == 1].copy()

print("\nHARVESTED RECORD COUNTS")
print("Total harvested:", len(harvested))
print("Quantity present:", harvested["sa3iiiq23a"].notna().sum())
print("Factor present:", harvested["sa3iiiq23_conv"].notna().sum())
print("Factor missing:", harvested["sa3iiiq23_conv"].isna().sum())

print("\nFACTOR DISTRIBUTION BY UNIT AND SIZE")
summary = (
    harvested.groupby(
        ["sa3iiiq23b", "sa3iiiq23c"],
        dropna=False
    )
    .agg(
        records=("sa3iiiq23_conv", "size"),
        factor_present=("sa3iiiq23_conv", "count"),
        factor_min=("sa3iiiq23_conv", "min"),
        factor_median=("sa3iiiq23_conv", "median"),
        factor_max=("sa3iiiq23_conv", "max"),
        quantity_min=("sa3iiiq23a", "min"),
        quantity_median=("sa3iiiq23a", "median"),
        quantity_max=("sa3iiiq23a", "max"),
        crops=("cropcode", "nunique")
    )
    .reset_index()
)

print(summary.to_string(index=False))

print("\nFACTOR DISTRIBUTION BY CROP AND UNIT")
summary2 = (
    harvested.groupby(
        ["cropcode", "sa3iiiq23b", "sa3iiiq23c"],
        dropna=False
    )
    .agg(
        records=("sa3iiiq23_conv", "size"),
        factor_present=("sa3iiiq23_conv", "count"),
        factor_min=("sa3iiiq23_conv", "min"),
        factor_median=("sa3iiiq23_conv", "median"),
        factor_max=("sa3iiiq23_conv", "max")
    )
    .reset_index()
)

print(summary2.to_string(index=False))

print("\nEXAMPLE RECORDS WITH FACTORS")
with_factor = harvested[harvested["sa3iiiq23_conv"].notna()]
print(with_factor.head(40).to_string(index=False))

print("\nEXAMPLE RECORDS WITHOUT FACTORS")
without_factor = harvested[harvested["sa3iiiq23_conv"].isna()]
print(without_factor.head(40).to_string(index=False))

print("\nAUDIT COMPLETE — NO SOURCE DATA MODIFIED")
