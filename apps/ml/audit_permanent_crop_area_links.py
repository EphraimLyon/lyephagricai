from pathlib import Path

import numpy as np
import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

PLOT_KEYS = ["zone", "state", "lga", "sector", "ea", "hhid", "plotid"]
CROP_KEYS = PLOT_KEYS + ["cropcode"]

FILES = {
    "roster": BASE / "sect11f_plantingw5.dta",
    "area": BASE / "sect11a1_plantingw5.dta",
    "harvest": BASE / "secta3iii_harvestw5.dta",
}


def load_file(name):
    path = FILES[name]
    if not path.exists():
        raise FileNotFoundError(f"Missing source file: {path}")

    df, meta = pyreadstat.read_dta(str(path))
    print(f"\n{name.upper()}: {path.name}")
    print(f"Rows: {len(df):,} | Columns: {len(df.columns)}")
    return df, meta


def duplicate_count(df, keys):
    available = [c for c in keys if c in df.columns]
    if len(available) != len(keys):
        missing = sorted(set(keys) - set(available))
        print(f"Missing key columns: {missing}")
        return None

    complete = df[available].notna().all(axis=1)
    return int(df.loc[complete].duplicated(available, keep=False).sum())


def match_count(left, right, keys):
    left_valid = left[keys].dropna()
    right_valid = right[keys].dropna()

    right_index = pd.MultiIndex.from_frame(right_valid.drop_duplicates())
    left_index = pd.MultiIndex.from_frame(left_valid)

    return int(left_index.isin(right_index).sum()), len(left_valid)


roster, roster_meta = load_file("roster")
area, area_meta = load_file("area")
harvest, harvest_meta = load_file("harvest")

print("\n" + "=" * 75)
print("1. KEY AND DUPLICATE AUDIT")
print("=" * 75)

for name, df in [
    ("Planting roster", roster),
    ("Plot area", area),
    ("Tree/permanent harvest", harvest),
]:
    keys = CROP_KEYS if name != "Plot area" else PLOT_KEYS
    duplicates = duplicate_count(df, keys)
    print(f"{name}: duplicate rows on key = {duplicates}")

print("\n" + "=" * 75)
print("2. PERMANENT-CROP AREA PERCENTAGE")
print("=" * 75)

if "s11fq14" not in roster.columns:
    raise KeyError("s11fq14 is missing from the planting roster.")

pct = pd.to_numeric(roster["s11fq14"], errors="coerce")
valid_pct = pct.between(0, 100)

print(f"Roster records: {len(roster):,}")
print(f"s11fq14 populated: {pct.notna().sum():,}")
print(f"s11fq14 valid (0-100): {valid_pct.sum():,}")
print(f"s11fq14 invalid but populated: {(pct.notna() & ~valid_pct).sum():,}")
print(f"s11fq14 equal to zero: {pct.eq(0).sum():,}")
print("\nPercentage distribution:")
print(pct[valid_pct].value_counts().sort_index().to_string())

print("\nCrop-type variable candidates:")
for col in roster.columns:
    if col.lower() in {"s11fq2", "s11fq2a", "s11fq13"}:
        print(f"\n{col}:")
        print(roster[col].value_counts(dropna=False).to_string())
        print("Label:", roster_meta.column_names_to_labels.get(col, ""))

print("\n" + "=" * 75)
print("3. LINK ROSTER TO PLOT AREA")
print("=" * 75)

area_columns = [
    c for c in [
        *PLOT_KEYS,
        "s11mq1",
        "s11mq3",
        "SR_hect",
        "s11aq3_number",
        "s11aq3_unit",
    ]
    if c in area.columns
]

area_small = area[area_columns].copy()

matched_area, eligible_area = match_count(
    roster, area_small, PLOT_KEYS
)

print(f"Roster records with complete plot keys: {roster[PLOT_KEYS].notna().all(axis=1).sum():,}")
print(f"Roster records matching a plot-area record: {matched_area:,}")
print(f"Roster records eligible for plot-area matching: {eligible_area:,}")

print("\nArea fields available:")
for col in area_columns:
    if col not in PLOT_KEYS:
        print(f"{col}: {area_meta.column_names_to_labels.get(col, '')}")

print("\n" + "=" * 75)
print("4. LINK ROSTER TO TREE/PERMANENT HARVEST")
print("=" * 75)

matched_harvest, eligible_roster = match_count(
    roster, harvest, CROP_KEYS
)

print(f"Roster records with complete crop keys: {eligible_roster:,}")
print(f"Roster records matching a tree/permanent harvest record: {matched_harvest:,}")

harvest_columns = [
    c for c in [
        "sa3iiiq17",
        "sa3iiiq23a",
        "sa3iiiq23b",
        "sa3iiiq23c",
        "sa3iiiq23_conv",
        "sa3iiiq24",
    ]
    if c in harvest.columns
]

print("\nHarvest fields available:")
for col in harvest_columns:
    print(f"{col}: {harvest_meta.column_names_to_labels.get(col, '')}")

if "sa3iiiq17" in harvest.columns:
    print("\nHarvest status (sa3iiiq17):")
    print(harvest["sa3iiiq17"].value_counts(dropna=False).sort_index().to_string())

print("\n" + "=" * 75)
print("5. AREA-PERCENTAGE RECORDS: LINKAGE CHECK")
print("=" * 75)

pct_roster = roster.loc[valid_pct].copy()

matched_pct_area, eligible_pct_area = match_count(
    pct_roster, area, PLOT_KEYS
)
matched_pct_harvest, eligible_pct_harvest = match_count(
    pct_roster, harvest, CROP_KEYS
)

print(f"Records with valid s11fq14: {len(pct_roster):,}")
print(f"Valid-percentage records matching plot area: {matched_pct_area:,} / {eligible_pct_area:,}")
print(f"Valid-percentage records matching tree harvest: {matched_pct_harvest:,} / {eligible_pct_harvest:,}")

print("\n" + "=" * 75)
print("6. SOURCE DATA INTEGRITY")
print("=" * 75)
print("No source records have been modified.")
print("No area conversion or crop-area allocation has been applied.")
print("No records have been deleted.")
print("\nAUDIT COMPLETE")
