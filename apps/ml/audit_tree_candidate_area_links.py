from pathlib import Path
import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

FILES = {
    "roster": BASE / "sect11f_plantingw5.dta",
    "area": BASE / "sect11a1_plantingw5.dta",
    "harvest": BASE / "secta3iii_harvestw5.dta",
}

PLOT_KEYS = ["zone", "state", "lga", "sector", "ea", "hhid", "plotid"]
CROP_KEYS = PLOT_KEYS + ["cropcode"]
HOUSEHOLD_KEYS = ["zone", "state", "hhid"]

def load(name):
    df, meta = pyreadstat.read_dta(str(FILES[name]))
    print(f"Loaded {name}: {len(df):,} rows")
    return df, meta

roster, roster_meta = load("roster")
area, area_meta = load("area")
harvest, harvest_meta = load("harvest")

trees = roster.loc[roster["s11fq2"].eq(2)].copy()

# Find records unmatched under the strict crop key.
strict = harvest.merge(
    trees[CROP_KEYS].drop_duplicates(),
    on=CROP_KEYS,
    how="left",
    indicator="strict_match",
)

unmatched = strict.loc[strict["strict_match"].eq("left_only")].copy()

# Candidate tree-planting records with the same household, plot and crop,
# while deliberately ignoring LGA and EA.
candidate_keys = ["zone", "state", "sector", "hhid", "plotid", "cropcode"]

candidates = unmatched.merge(
    trees,
    on=candidate_keys,
    how="left",
    suffixes=("_harvest", "_roster"),
    indicator="candidate_match",
)

print("\n" + "=" * 85)
print("1. CANDIDATE PLANTING-ROSTER RECORDS")
print("=" * 85)

print(f"Unmatched harvest records: {len(unmatched)}")
print(f"Candidate records found: {candidates['candidate_match'].eq('both').sum()}")

display_cols = [
    "hhid", "plotid", "cropcode",
    "lga_harvest", "ea_harvest",
    "lga_roster", "ea_roster",
    "s11fq13", "s11fq14",
]

available = [c for c in display_cols if c in candidates.columns]
print(candidates.loc[
    candidates["candidate_match"].eq("both"), available
].to_string(index=False))

# Inspect area records using household, sector and plot ID,
# without requiring LGA or EA to match.
area_keys = ["zone", "state", "sector", "hhid", "plotid"]

area_candidates = unmatched.merge(
    area,
    on=area_keys,
    how="left",
    suffixes=("_harvest", "_area"),
    indicator="area_candidate_match",
)

print("\n" + "=" * 85)
print("2. PLOT-AREA CANDIDATES")
print("=" * 85)

print(
    area_candidates["area_candidate_match"]
    .value_counts(dropna=False)
    .to_string()
)

area_cols = [
    "hhid", "plotid", "cropcode",
    "lga_harvest", "ea_harvest",
    "lga_area", "ea_area",
    "s11mq1", "s11mq3", "SR_hect",
    "s11aq3_number", "s11aq3_unit",
]

available = [c for c in area_cols if c in area_candidates.columns]
print(area_candidates[available].to_string(index=False))

# Search household IDs more broadly, including across zone/state,
# to investigate household 289007.
target = 289007

print("\n" + "=" * 85)
print("3. BROADER SEARCH FOR HOUSEHOLD 289007")
print("=" * 85)

for name, df in [("FULL PLANTING ROSTER", roster), ("PLOT AREA FILE", area)]:
    found = df.loc[df["hhid"].eq(target)].copy()
    print(f"\n{name}: {len(found)} records")

    if len(found):
        cols = [
            c for c in [
                "zone", "state", "lga", "sector", "ea",
                "hhid", "plotid", "cropcode", "s11fq2",
                "s11fq13", "s11fq14",
                "s11mq1", "s11mq3", "SR_hect",
                "s11aq3_number", "s11aq3_unit",
            ]
            if c in found.columns
        ]
        print(found[cols].to_string(index=False))

# Check whether any of the four unmatched 289007 crop codes occur
# in the full planting roster under another household/geography.
print("\n" + "=" * 85)
print("4. CROP-CODE SEARCH FOR HOUSEHOLD 289007 HARVEST RECORDS")
print("=" * 85)

target_rows = unmatched.loc[unmatched["hhid"].eq(target)]

for _, h in target_rows.iterrows():
    matches = roster.loc[
        roster["cropcode"].eq(h["cropcode"])
    ].copy()

    print(
        f"\nHarvest plot={h['plotid']}, cropcode={h['cropcode']}: "
        f"{len(matches)} roster records with this crop code"
    )

    if len(matches):
        cols = [
            c for c in [
                "zone", "state", "lga", "sector",
                "ea", "hhid", "plotid", "cropcode", "s11fq2"
            ]
            if c in matches.columns
        ]
        print(matches[cols].head(20).to_string(index=False))

print("\nAUDIT COMPLETE")
print("No source data modified. No records merged or repaired.")
