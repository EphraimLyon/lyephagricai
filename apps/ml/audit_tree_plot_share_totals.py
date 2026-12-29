from pathlib import Path
import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

PLOT_KEYS = [
    "zone", "state", "lga", "sector", "ea", "hhid", "plotid"
]
CROP_KEYS = PLOT_KEYS + ["cropcode"]


def load(filename):
    return pyreadstat.read_dta(str(BASE / filename))[0]


roster = load("sect11f_plantingw5.dta")
harvest = load("secta3iii_harvestw5.dta")
area = load("sect11a1_plantingw5.dta")

print("Loaded:")
print(f"  Roster:  {len(roster):,}")
print(f"  Harvest: {len(harvest):,}")
print(f"  Area:    {len(area):,}")

# Identify harvest records with an exact crop-roster match.
matched = harvest.merge(
    roster[CROP_KEYS + ["s11fq13", "s11fq14"]],
    on=CROP_KEYS,
    how="inner",
    validate="one_to_one"
)

print(f"\nStrictly matched harvest records: {len(matched):,}")

# Identify every plot containing at least one strictly matched harvest record.
harvested_plot_keys = matched[PLOT_KEYS].drop_duplicates()

# Retain ALL crop records on those plots, including crops absent from harvest.
plot_roster = roster.merge(
    harvested_plot_keys,
    on=PLOT_KEYS,
    how="inner",
    validate="many_to_one"
)

plot_roster["crop_share_pct"] = pd.to_numeric(
    plot_roster["s11fq14"], errors="coerce"
)
plot_roster["orchard_yes"] = pd.to_numeric(
    plot_roster["s11fq13"], errors="coerce"
).eq(1)

# Add harvest status and quantity for each crop where a strict match exists.
harvest_fields = CROP_KEYS + [
    "sa3iiiq17", "sa3iiiq23a", "sa3iiiq23b",
    "sa3iiiq23c", "sa3iiiq23_conv"
]

plot_roster = plot_roster.merge(
    harvest[harvest_fields],
    on=CROP_KEYS,
    how="left",
    validate="one_to_one"
)

plot_roster["harvested"] = pd.to_numeric(
    plot_roster["sa3iiiq17"], errors="coerce"
).eq(1)

# Calculate crop-share totals across the FULL planting roster per plot.
summaries = []

for key, group in plot_roster.groupby(PLOT_KEYS, dropna=False):
    orchard = group[group["orchard_yes"]]
    valid = orchard["crop_share_pct"].dropna()

    summaries.append({
        **dict(zip(PLOT_KEYS, key)),
        "roster_crop_records": len(group),
        "orchard_crop_records": len(orchard),
        "valid_share_records": len(valid),
        "crop_share_sum_pct": valid.sum() if len(valid) else None,
        "harvest_records": int(group["sa3iiiq17"].notna().sum()),
        "harvested_records": int(group["harvested"].sum()),
        "not_harvested_records": int(
            (pd.to_numeric(group["sa3iiiq17"], errors="coerce") == 2).sum()
        ),
    })

summary = pd.DataFrame(summaries)

summary["share_status"] = "NO_VALID_SHARE"
summary.loc[
    summary["crop_share_sum_pct"].notna()
    & (summary["crop_share_sum_pct"] <= 100),
    "share_status"
] = "WITHIN_100_PERCENT"
summary.loc[
    summary["crop_share_sum_pct"] > 100,
    "share_status"
] = "EXCEEDS_100_PERCENT"

print("\n" + "=" * 90)
print("1. PLOT-LEVEL SHARE TOTALS")
print("=" * 90)

print(f"Plots containing strict harvest matches: {len(summary):,}")
print(f"Plots with valid crop shares: {(summary['valid_share_records'] > 0).sum():,}")
print(f"Plots within 100%: {(summary['share_status'] == 'WITHIN_100_PERCENT').sum():,}")
print(f"Plots exceeding 100%: {(summary['share_status'] == 'EXCEEDS_100_PERCENT').sum():,}")
print(f"Plots without valid shares: {(summary['share_status'] == 'NO_VALID_SHARE').sum():,}")

print("\nShare-status distribution:")
print(summary["share_status"].value_counts(dropna=False).to_string())

print("\n" + "=" * 90)
print("2. PLOTS WITH CROP-SHARE TOTALS ABOVE 100%")
print("=" * 90)

over = summary[summary["share_status"] == "EXCEEDS_100_PERCENT"].copy()

if over.empty:
    print("None.")
else:
    print(
        over.sort_values("crop_share_sum_pct", ascending=False)
        .to_string(index=False)
    )

    print("\nCrop-level details for these plots:")

    detail = plot_roster.merge(
        over[PLOT_KEYS],
        on=PLOT_KEYS,
        how="inner",
        validate="many_to_one"
    )

    cols = PLOT_KEYS + [
        "cropcode", "s11fq13", "s11fq14",
        "sa3iiiq17", "sa3iiiq23a", "sa3iiiq23b"
    ]

    print(
        detail[cols]
        .sort_values(PLOT_KEYS + ["cropcode"])
        .to_string(index=False)
    )

print("\n" + "=" * 90)
print("3. HARVESTED RECORDS BY SHARE STATUS")
print("=" * 90)

print(
    summary.groupby("share_status", dropna=False)
    .agg(
        plots=("hhid", "size"),
        harvest_records=("harvest_records", "sum"),
        harvested_records=("harvested_records", "sum"),
        not_harvested_records=("not_harvested_records", "sum"),
    )
    .to_string()
)

print("\n" + "=" * 90)
print("4. CROP-LEVEL AREA CANDIDATES")
print("=" * 90)

# A crop-specific area can be calculated only where its own share is valid.
crop_candidates = plot_roster[
    plot_roster["orchard_yes"]
    & plot_roster["crop_share_pct"].between(0, 100)
].copy()

crop_candidates = crop_candidates.merge(
    summary[PLOT_KEYS + ["share_status", "crop_share_sum_pct"]],
    on=PLOT_KEYS,
    how="left",
    validate="many_to_one"
)

print(f"Crop records with valid individual shares: {len(crop_candidates):,}")
print(
    "Of these, records on plots exceeding 100% total share:",
    int((crop_candidates["share_status"] == "EXCEEDS_100_PERCENT").sum())
)
print(
    "Of these, reported harvested records:",
    int(crop_candidates["harvested"].sum())
)
print(
    "Harvested records on plots within 100%:",
    int((
        crop_candidates["harvested"]
        & crop_candidates["share_status"].eq("WITHIN_100_PERCENT")
    ).sum())
)
print(
    "Harvested records on plots exceeding 100%:",
    int((
        crop_candidates["harvested"]
        & crop_candidates["share_status"].eq("EXCEEDS_100_PERCENT")
    ).sum())
)

print("\nAUDIT COMPLETE")
print("No source data modified. No records merged or repaired.")
