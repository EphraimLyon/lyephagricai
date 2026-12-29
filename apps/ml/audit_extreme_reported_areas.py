import pyreadstat
import pandas as pd

path = "apps/ml/data/raw/external/ghs_wave5_stata_v03/sect11a1_plantingw5.dta"

a, meta = pyreadstat.read_dta(path)

keys = [
    "zone", "state", "lga", "sector",
    "ea", "hhid", "plotid"
]

print("ORIGINAL VARIABLE LABELS")

for col in ["s11aq3_number", "s11aq3_unit", "SR_hect", "s11mq3"]:
    print(f"\n{col}: {meta.column_names_to_labels.get(col)}")
    print("Value labels:", meta.variable_value_labels.get(col, {}))

print("\nLARGEST SELF-REPORTED AREAS")

cols = keys + [
    "s11aq3_number",
    "s11aq3_unit",
    "SR_hect",
    "s11mq3"
]

extreme = a.nlargest(30, "SR_hect")

print(extreme[cols].to_string(index=False))

print("\nSUMMARY BY REPORTED UNIT")

print(
    a.groupby("s11aq3_unit", dropna=False)
    .agg(
        records=("SR_hect", "size"),
        mean_area=("SR_hect", "mean"),
        median_area=("SR_hect", "median"),
        max_area=("SR_hect", "max")
    )
    .to_string()
)

print("\nAUDIT COMPLETE. ORIGINAL DATA UNCHANGED.")

