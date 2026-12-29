from pathlib import Path
import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

PLOT_KEYS = [
    "zone", "state", "lga", "sector", "ea", "hhid", "plotid"
]

CROP_KEYS = PLOT_KEYS + ["cropcode"]

RELAXED_PLOT_KEYS = [
    "zone", "state", "sector", "hhid", "plotid"
]

RELAXED_CROP_KEYS = RELAXED_PLOT_KEYS + ["cropcode"]


def load(filename):
    df, _ = pyreadstat.read_dta(str(BASE / filename))
    return df


roster = load("sect11f_plantingw5.dta")
area = load("sect11a1_plantingw5.dta")
harvest = load("secta3iii_harvestw5.dta")

print("Loaded datasets:")
print(f"  Roster:  {len(roster):,}")
print(f"  Area:    {len(area):,}")
print(f"  Harvest: {len(harvest):,}")

# Identify harvest records that fail the strict crop-level roster match.
roster_keys = roster[CROP_KEYS].drop_duplicates()

strict = harvest.merge(
    roster_keys,
    on=CROP_KEYS,
    how="left",
    indicator=True,
)

unmatched = strict.loc[strict["_merge"] == "left_only"].drop(
    columns="_merge"
).copy()

# Find candidate roster records while ignoring LGA and EA.
roster_candidates = roster[
    RELAXED_CROP_KEYS + ["lga", "ea", "s11fq2", "s11fq13", "s11fq14"]
].drop_duplicates()

candidates = unmatched.merge(
    roster_candidates,
    on=RELAXED_CROP_KEYS,
    how="inner",
    suffixes=("_harvest", "_roster"),
)

print("\nUnmatched harvest records:", len(unmatched))
print("Candidate roster records:", len(candidates))

# Attach plot-level area records using the same relaxed plot keys.
area_columns = RELAXED_PLOT_KEYS + [
    "lga", "ea", "s11mq1", "s11mq3", "SR_hect",
    "s11aq3_number", "s11aq3_unit",
]

area_candidates = area[area_columns].drop_duplicates(
    subset=RELAXED_PLOT_KEYS
)

result = candidates.merge(
    area_candidates,
    on=RELAXED_PLOT_KEYS,
    how="left",
    suffixes=("", "_area"),
)

# Convert GPS square metres to hectares.
result["gps_area_ha"] = pd.to_numeric(
    result["s11mq3"], errors="coerce"
) / 10000

result["self_reported_area_ha"] = pd.to_numeric(
    result["SR_hect"], errors="coerce"
)

# Preserve both sources. Select GPS only when GPS status indicates
# a successful GPS measurement and its area is positive.
gps_valid = (
    result["s11mq1"].eq(1)
    & result["gps_area_ha"].gt(0)
)

result["selected_plot_area_ha"] = result["self_reported_area_ha"]
result.loc[gps_valid, "selected_plot_area_ha"] = (
    result.loc[gps_valid, "gps_area_ha"]
)

# Only orchard/plantation records with a valid percentage can provide
# a crop-specific planted-area estimate.
result["crop_share_pct"] = pd.to_numeric(
    result["s11fq14"], errors="coerce"
)

valid_share = (
    result["s11fq13"].eq(1)
    & result["crop_share_pct"].between(0, 100)
)

result["candidate_crop_area_ha"] = pd.NA
result.loc[valid_share, "candidate_crop_area_ha"] = (
    result.loc[valid_share, "selected_plot_area_ha"]
    * result.loc[valid_share, "crop_share_pct"] / 100
)

print("\n" + "=" * 100)
print("1. CANDIDATE RECORDS AND AREA SOURCES")
print("=" * 100)

display_columns = [
    "hhid", "plotid", "cropcode",
    "lga_harvest", "lga_roster", "ea_roster",
    "s11fq13", "crop_share_pct",
    "s11mq1", "gps_area_ha", "self_reported_area_ha",
    "selected_plot_area_ha", "candidate_crop_area_ha",
]

print(result[display_columns].to_string(index=False))


print("\n" + "=" * 100)
print("2. CROP SHARE TOTALS PER CANDIDATE PLOT")
print("=" * 100)

plot_summary = (
    result.groupby(RELAXED_PLOT_KEYS, dropna=False)
    .agg(
        candidate_crop_records=("cropcode", "nunique"),
        crop_share_sum_pct=("crop_share_pct", "sum"),
        valid_share_records=("crop_share_pct", "count"),
        plot_area_ha=("selected_plot_area_ha", "first"),
        gps_area_ha=("gps_area_ha", "first"),
        self_reported_area_ha=("self_reported_area_ha", "first"),
    )
    .reset_index()
)

plot_summary["share_status"] = "NO_VALID_SHARE"

plot_summary.loc[
    plot_summary["valid_share_records"].gt(0)
    & plot_summary["crop_share_sum_pct"].le(100),
    "share_status",
] = "WITHIN_100_PERCENT"

plot_summary.loc[
    plot_summary["crop_share_sum_pct"].gt(100),
    "share_status",
] = "EXCEEDS_100_PERCENT"

print(plot_summary.to_string(index=False))


print("\n" + "=" * 100)
print("3. SUMMARY")
print("=" * 100)

print("Candidate records:", len(result))
print("Records with orchard flag yes:", result["s11fq13"].eq(1).sum())
print("Records with valid crop share:", valid_share.sum())
print(
    "Records with calculable candidate crop area:",
    result["candidate_crop_area_ha"].notna().sum(),
)
print(
    "Plots with share totals above 100%:",
    plot_summary["share_status"].eq("EXCEEDS_100_PERCENT").sum(),
)
print(
    "Plots with share totals within 100%:",
    plot_summary["share_status"].eq("WITHIN_100_PERCENT").sum(),
)
print(
    "Plots without valid crop shares:",
    plot_summary["share_status"].eq("NO_VALID_SHARE").sum(),
)

print("\nAUDIT COMPLETE")
print("No source data modified. No records merged or repaired.")
