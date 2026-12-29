from pathlib import Path
import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

ROSTER_FILE = BASE / "sect11f_plantingw5.dta"
HARVEST_FILE = BASE / "secta3iii_harvestw5.dta"

PLOT_KEYS = ["zone", "state", "lga", "sector", "ea", "hhid", "plotid"]
CROP_KEYS = PLOT_KEYS + ["cropcode"]

HOUSEHOLD_KEYS = ["zone", "state", "hhid"]
SECTOR_KEYS = ["zone", "state", "sector", "hhid"]

roster, _ = pyreadstat.read_dta(str(ROSTER_FILE))
harvest, _ = pyreadstat.read_dta(str(HARVEST_FILE))

# Keep only tree/permanent crop planting records.
trees = roster.loc[roster["s11fq2"].eq(2)].copy()

# Identify harvest records that do not match the full crop key.
roster_crop_keys = trees[CROP_KEYS].drop_duplicates()

matched = harvest.merge(
    roster_crop_keys,
    on=CROP_KEYS,
    how="left",
    indicator="crop_match",
)

unmatched = matched.loc[matched["crop_match"].eq("left_only")].copy()

print("=" * 85)
print("UNMATCHED TREE/PERMANENT HARVEST: HOUSEHOLD-LEVEL INVESTIGATION")
print("=" * 85)
print(f"Tree planting roster records: {len(trees):,}")
print(f"Tree harvest records: {len(harvest):,}")
print(f"Unmatched harvest records: {len(unmatched):,}")

if unmatched.empty:
    print("No unmatched harvest records. Nothing further to investigate.")
    raise SystemExit(0)

# Build lookup using progressively more restrictive identifiers.
household_groups = {
    key: group
    for key, group in trees.groupby(HOUSEHOLD_KEYS, dropna=False)
}

sector_groups = {
    key: group
    for key, group in trees.groupby(SECTOR_KEYS, dropna=False)
}

results = []

for _, h in unmatched.iterrows():
    household_key = tuple(h[k] for k in HOUSEHOLD_KEYS)
    sector_key = tuple(h[k] for k in SECTOR_KEYS)

    household_candidates = household_groups.get(
        household_key, trees.iloc[0:0]
    )

    sector_candidates = sector_groups.get(
        sector_key, trees.iloc[0:0]
    )

    same_plot = household_candidates.loc[
        household_candidates["plotid"].eq(h["plotid"])
    ]

    same_crop = household_candidates.loc[
        household_candidates["cropcode"].eq(h["cropcode"])
    ]

    same_plot_and_crop = same_plot.loc[
        same_plot["cropcode"].eq(h["cropcode"])
    ]

    results.append({
        "state": h["state"],
        "lga_harvest": h["lga"],
        "ea_harvest": h["ea"],
        "sector": h["sector"],
        "hhid": h["hhid"],
        "plotid": h["plotid"],
        "cropcode": h["cropcode"],
        "harvest_status": h["sa3iiiq17"],
        "household_candidates": len(household_candidates),
        "sector_candidates": len(sector_candidates),
        "same_plot_candidates": len(same_plot),
        "same_crop_candidates": len(same_crop),
        "same_plot_and_crop": len(same_plot_and_crop),
        "candidate_lgas": ",".join(
            map(str, sorted(household_candidates["lga"].dropna().unique()))
        ),
        "candidate_eas": ",".join(
            map(str, sorted(household_candidates["ea"].dropna().unique()))
        ),
        "candidate_plotids": ",".join(
            map(str, sorted(household_candidates["plotid"].dropna().unique()))
        ),
        "candidate_cropcodes": ",".join(
            map(str, sorted(household_candidates["cropcode"].dropna().unique()))
        ),
    })

report = pd.DataFrame(results)

print("\n" + "=" * 85)
print("1. HOUSEHOLD-LEVEL MATCH SUMMARY")
print("=" * 85)

print(
    report[
        [
            "hhid",
            "plotid",
            "cropcode",
            "household_candidates",
            "sector_candidates",
            "same_plot_candidates",
            "same_crop_candidates",
            "same_plot_and_crop",
        ]
    ].to_string(index=False)
)

print("\n" + "=" * 85)
print("2. GEOGRAPHIC IDENTIFIER COMPARISON")
print("=" * 85)

print(
    report[
        [
            "hhid",
            "lga_harvest",
            "ea_harvest",
            "candidate_lgas",
            "candidate_eas",
            "candidate_plotids",
        ]
    ].to_string(index=False)
)

print("\n" + "=" * 85)
print("3. CROP-CODE CANDIDATES")
print("=" * 85)

print(
    report[
        [
            "hhid",
            "plotid",
            "cropcode",
            "candidate_cropcodes",
            "same_plot_and_crop",
        ]
    ].to_string(index=False)
)

print("\n" + "=" * 85)
print("4. SUMMARY")
print("=" * 85)

print(f"Unmatched records: {len(report)}")
print(
    "Records with same household candidates:",
    report["household_candidates"].gt(0).sum(),
)
print(
    "Records with same sector-level candidates:",
    report["sector_candidates"].gt(0).sum(),
)
print(
    "Records with same household and plot ID:",
    report["same_plot_candidates"].gt(0).sum(),
)
print(
    "Records with same household and crop code:",
    report["same_crop_candidates"].gt(0).sum(),
)
print(
    "Records matching both plot ID and crop code:",
    report["same_plot_and_crop"].gt(0).sum(),
)

print("\nAUDIT COMPLETE")
print("No source data modified. No records merged or repaired.")
