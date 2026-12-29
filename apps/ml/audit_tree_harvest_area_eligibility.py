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


harvest = load("secta3iii_harvestw5.dta")
roster = load("sect11f_plantingw5.dta")
area = load("sect11a1_plantingw5.dta")

print("Loaded:")
print("Harvest:", len(harvest))
print("Roster:", len(roster))
print("Area:", len(area))

# Ensure the join keys are unique where expected.
print("\nDuplicate key checks:")
print("Roster crop-key duplicates:", roster.duplicated(CROP_KEYS).sum())
print("Area plot-key duplicates:", area.duplicated(PLOT_KEYS).sum())

# Strict harvest-to-roster join.
roster_columns = CROP_KEYS + [
    "s11fq2", "s11fq13", "s11fq14", "s11fq15", "s11fq17"
]

matched = harvest.merge(
    roster[roster_columns],
    on=CROP_KEYS,
    how="left",
    indicator="roster_match",
    validate="many_to_one",
)

matched["strict_roster_match"] = matched["roster_match"].eq("both")

# Strict plot-area join.
area_columns = PLOT_KEYS + [
    "s11mq1", "s11mq3", "SR_hect",
    "s11aq3_number", "s11aq3_unit"
]

matched = matched.merge(
    area[area_columns],
    on=PLOT_KEYS,
    how="left",
    indicator="area_match",
    validate="many_to_one",
)

matched["strict_area_match"] = matched["area_match"].eq("both")

# Convert and preserve both area sources.
matched["gps_area_ha"] = pd.to_numeric(
    matched["s11mq3"], errors="coerce"
) / 10000

matched["self_reported_area_ha"] = pd.to_numeric(
    matched["SR_hect"], errors="coerce"
)

gps_valid = (
    matched["s11mq1"].eq(1)
    & matched["gps_area_ha"].gt(0)
)

matched["selected_plot_area_ha"] = matched["self_reported_area_ha"]
matched.loc[gps_valid, "selected_plot_area_ha"] = (
    matched.loc[gps_valid, "gps_area_ha"]
)

# Crop-specific planted area is available only for orchard records
# with a valid s11fq14 percentage.
matched["crop_share_pct"] = pd.to_numeric(
    matched["s11fq14"], errors="coerce"
)

valid_share = (
    matched["s11fq13"].eq(1)
    & matched["crop_share_pct"].between(0, 100)
)

matched["crop_area_ha"] = pd.NA

eligible_area = (
    matched["strict_roster_match"]
    & matched["strict_area_match"]
    & valid_share
    & matched["selected_plot_area_ha"].gt(0)
)

matched.loc[eligible_area, "crop_area_ha"] = (
    matched.loc[eligible_area, "selected_plot_area_ha"]
    * matched.loc[eligible_area, "crop_share_pct"] / 100
)

# Harvest status.
matched["harvested"] = matched["sa3iiiq17"].eq(1)

print("\n" + "=" * 90)
print("1. STRICT MATCH RESULTS")
print("=" * 90)

print("Harvest records:", len(matched))
print("Strict roster matches:", matched["strict_roster_match"].sum())
print("Strict roster unmatched:", (~matched["strict_roster_match"]).sum())
print("Strict area matches:", matched["strict_area_match"].sum())
print("Strict area unmatched:", (~matched["strict_area_match"]).sum())

print("\n" + "=" * 90)
print("2. ROSTER CROP CLASSIFICATION")
print("=" * 90)

print("Orchard/plantation yes:", matched["s11fq13"].eq(1).sum())
print("Orchard/plantation no:", matched["s11fq13"].eq(2).sum())
print("Missing orchard classification:", matched["s11fq13"].isna().sum())
print("Valid crop-share percentages:", valid_share.sum())

print("\n" + "=" * 90)
print("3. AREA ELIGIBILITY")
print("=" * 90)

print("Valid GPS areas:", gps_valid.sum())
print(
    "Positive self-reported areas:",
    matched["self_reported_area_ha"].gt(0).sum()
)
print(
    "Positive selected plot areas:",
    matched["selected_plot_area_ha"].gt(0).sum()
)
print("Records with calculable crop area:", eligible_area.sum())

print("\n" + "=" * 90)
print("4. HARVEST STATUS AND AREA ELIGIBILITY")
print("=" * 90)

matched["area_class"] = "NO_CROP_SPECIFIC_AREA"

matched.loc[
    matched["crop_area_ha"].notna(),
    "area_class"
] = "CROP_AREA_AVAILABLE"

matched.loc[
    ~matched["strict_roster_match"],
    "area_class"
] = "UNMATCHED_ROSTER"

print(
    pd.crosstab(
        matched["area_class"],
        matched["harvested"],
        margins=True,
    ).to_string()
)

print("\n" + "=" * 90)
print("5. AREA ELIGIBILITY BY CROP CODE")
print("=" * 90)

crop_summary = (
    matched.groupby("cropcode", dropna=False)
    .agg(
        harvest_records=("cropcode", "size"),
        strict_roster_matches=("strict_roster_match", "sum"),
        harvested_records=("harvested", "sum"),
        crop_area_records=("crop_area_ha", "count"),
        orchard_yes=("s11fq13", lambda x: x.eq(1).sum()),
    )
    .reset_index()
    .sort_values("harvest_records", ascending=False)
)

print(crop_summary.to_string(index=False))

print("\n" + "=" * 90)
print("6. STRICTLY MATCHED RECORDS WITHOUT CROP AREA")
print("=" * 90)

unresolved = matched[
    matched["strict_roster_match"]
    & matched["harvested"]
    & matched["crop_area_ha"].isna()
]

columns = [
    "state", "lga", "ea", "hhid", "plotid", "cropcode",
    "s11fq13", "s11fq14", "s11mq1",
    "gps_area_ha", "self_reported_area_ha",
    "sa3iiiq17", "sa3iiiq23a", "sa3iiiq23b",
]

print("Records:", len(unresolved))
print(unresolved[columns].to_string(index=False))

print("\nAUDIT COMPLETE")
print("No source data modified. No records merged or repaired.")
