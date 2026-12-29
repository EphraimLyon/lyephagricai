from pathlib import Path

import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

PLOT_KEYS = ["zone", "state", "lga", "sector", "ea", "hhid", "plotid"]
CROP_KEYS = PLOT_KEYS + ["cropcode"]


def load(name):
    df, meta = pyreadstat.read_dta(str(BASE / name))
    print(f"Loaded {name}: {len(df):,} rows")
    return df, meta


roster, rmeta = load("sect11f_plantingw5.dta")
harvest, hmeta = load("secta3iii_harvestw5.dta")

# Restrict the planting roster to tree/permanent crops.
trees = roster.loc[roster["s11fq2"].eq(2)].copy()
trees["area_pct"] = pd.to_numeric(trees["s11fq14"], errors="coerce")

orchard = trees.loc[trees["s11fq13"].eq(1)].copy()
non_orchard = trees.loc[trees["s11fq13"].eq(2)].copy()

print("\n" + "=" * 75)
print("1. ORCHARD/PERCENTAGE LOGIC")
print("=" * 75)

print(f"Tree/permanent crop roster records: {len(trees):,}")
print(f"Orchard/plantation (s11fq13=1): {len(orchard):,}")
print(f"Not orchard/plantation (s11fq13=2): {len(non_orchard):,}")
print(f"Orchard records with s11fq14: {orchard['area_pct'].notna().sum():,}")
print(f"Orchard records missing s11fq14: {orchard['area_pct'].isna().sum():,}")
print(f"Non-orchard records with s11fq14: {non_orchard['area_pct'].notna().sum():,}")

print("\ns11fq13 label:")
print(rmeta.column_names_to_labels.get("s11fq13", ""))

print("\ns11fq14 label:")
print(rmeta.column_names_to_labels.get("s11fq14", ""))

print("\n" + "=" * 75)
print("2. PERCENTAGE TOTALS PER PLOT")
print("=" * 75)

valid = orchard.loc[orchard["area_pct"].between(0, 100)].copy()

plot_pct = (
    valid.groupby(PLOT_KEYS, dropna=False)
    .agg(
        crop_records=("cropcode", "size"),
        distinct_crops=("cropcode", "nunique"),
        percentage_sum=("area_pct", "sum"),
        percentage_min=("area_pct", "min"),
        percentage_max=("area_pct", "max"),
    )
    .reset_index()
)

multi = plot_pct.loc[plot_pct["distinct_crops"].gt(1)]
over_100 = plot_pct.loc[plot_pct["percentage_sum"].gt(100)]
exact_100 = plot_pct.loc[plot_pct["percentage_sum"].eq(100)]
under_100 = plot_pct.loc[plot_pct["percentage_sum"].lt(100)]

print(f"Plots with valid orchard percentages: {len(plot_pct):,}")
print(f"Plots with multiple distinct orchard crops: {len(multi):,}")
print(f"Plots whose percentage sum exceeds 100: {len(over_100):,}")
print(f"Plots whose percentage sum equals 100: {len(exact_100):,}")
print(f"Plots whose percentage sum is below 100: {len(under_100):,}")

print("\nDistribution of percentage totals:")
print(
    plot_pct["percentage_sum"]
    .value_counts()
    .sort_index()
    .to_string()
)

if len(over_100):
    print("\nPlots exceeding 100% (first 20):")
    print(
        over_100.sort_values("percentage_sum", ascending=False)
        .head(20)
        .to_string(index=False)
    )

if len(multi):
    print("\nMultiple-crop plots (first 20):")
    print(
        multi.sort_values("distinct_crops", ascending=False)
        .head(20)
        .to_string(index=False)
    )

print("\n" + "=" * 75)
print("3. CROP-CODE DETAILS")
print("=" * 75)

print("Most frequent tree crop codes in planting roster:")
print(trees["cropcode"].value_counts(dropna=False).head(30).to_string())

print("\nMost frequent tree crop codes with valid area percentages:")
print(valid["cropcode"].value_counts(dropna=False).head(30).to_string())

print("\n" + "=" * 75)
print("4. MATCHING ORCHARD PERCENTAGE RECORDS TO HARVEST")
print("=" * 75)

harvest_keys = harvest[CROP_KEYS].drop_duplicates()
valid_keys = valid[CROP_KEYS].drop_duplicates()

valid_match = valid.merge(
    harvest_keys,
    on=CROP_KEYS,
    how="left",
    indicator="plot_match",
)

unmatched_pct = valid_match.loc[valid_match["plot_match"].eq("left_only")].copy()

print(f"Valid percentage records: {len(valid):,}")
print(f"Matched to harvest: {(valid_match['plot_match'] == 'both').sum():,}")
print(f"Unmatched to harvest: {len(unmatched_pct):,}")

if len(unmatched_pct):
    print("\nPercentage-bearing records without harvest match:")
    print(
        unmatched_pct[
            CROP_KEYS + ["s11fq13", "s11fq14"]
        ].to_string(index=False)
    )

print("\n" + "=" * 75)
print("5. HARVEST RECORDS NOT MATCHING PLANTING ROSTER")
print("=" * 75)

roster_keys = trees[CROP_KEYS].drop_duplicates()

harvest_match = harvest.merge(
    roster_keys,
    on=CROP_KEYS,
    how="left",
    indicator="plot_match",
)

unmatched_harvest = harvest_match.loc[
    harvest_match["plot_match"].eq("left_only")
].copy()

print(f"Tree/permanent harvest records: {len(harvest):,}")
print(f"Matched to tree planting roster: {(harvest_match['plot_match'] == 'both').sum():,}")
print(f"Unmatched to tree planting roster: {len(unmatched_harvest):,}")

if len(unmatched_harvest):
    display_cols = CROP_KEYS + [
        c for c in ["FILTER", "sa3iiiq17", "sa3iiiq23a", "sa3iiiq23b"]
        if c in unmatched_harvest.columns
    ]
    print("\nUnmatched harvest records:")
    print(unmatched_harvest[display_cols].to_string(index=False))

print("\n" + "=" * 75)
print("6. PLOT-LEVEL MATCH CHECK FOR UNMATCHED HARVEST")
print("=" * 75)

if len(unmatched_harvest):
    roster_plot_keys = trees[PLOT_KEYS].drop_duplicates()

    plot_check = unmatched_harvest.merge(
        roster_plot_keys,
        on=PLOT_KEYS,
        how="left",
        indicator="plot_level_match",
    )

    print("Do unmatched harvest records have a planting-roster plot?")
    print(plot_check["plot_level_match"].value_counts().to_string())

    print("\nInterpretation:")
    print("- Both: plot exists in roster, but crop key did not match.")
    print("- Left_only: no matching tree-crop plot in the planting roster.")

print("\n" + "=" * 75)
print("7. HARVEST FILTER AND CROP STATUS")
print("=" * 75)

if "FILTER" in harvest.columns:
    print("FILTER distribution:")
    print(harvest["FILTER"].value_counts(dropna=False).to_string())

if "sa3iiiq17" in harvest.columns:
    print("\nHarvest status distribution:")
    print(harvest["sa3iiiq17"].value_counts(dropna=False).to_string())

print("\nAUDIT COMPLETE")
print("No source data modified. No crop areas or yields calculated.")
