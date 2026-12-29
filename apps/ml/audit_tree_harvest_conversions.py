from pathlib import Path
import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

PLOT_KEYS = [
    "zone", "state", "lga", "sector", "ea", "hhid", "plotid"
]
CROP_KEYS = PLOT_KEYS + ["cropcode"]


def load(filename):
    return pyreadstat.read_dta(str(BASE / filename))


harvest, hmeta = load("secta3iii_harvestw5.dta")
roster, rmeta = load("sect11f_plantingw5.dta")

# Strictly link harvest observations to the planting roster.
matched = harvest.merge(
    roster[CROP_KEYS + ["s11fq13", "s11fq14"]],
    on=CROP_KEYS,
    how="inner",
    validate="one_to_one"
)

# Calculate full-roster orchard crop-share totals per plot.
all_roster = roster.copy()
all_roster["orchard_yes"] = pd.to_numeric(
    all_roster["s11fq13"], errors="coerce"
).eq(1)
all_roster["share_pct"] = pd.to_numeric(
    all_roster["s11fq14"], errors="coerce"
)

orchard_shares = all_roster[all_roster["orchard_yes"]]

plot_shares = (
    orchard_shares.groupby(PLOT_KEYS, dropna=False)["share_pct"]
    .sum(min_count=1)
    .rename("plot_share_sum_pct")
    .reset_index()
)

matched = matched.merge(
    plot_shares,
    on=PLOT_KEYS,
    how="left",
    validate="many_to_one"
)

matched["harvested"] = pd.to_numeric(
    matched["sa3iiiq17"], errors="coerce"
).eq(1)

matched["crop_share_pct"] = pd.to_numeric(
    matched["s11fq14"], errors="coerce"
)

# Provisional clean-area subset: orchard, harvested, valid individual
# share, and full-roster orchard share total no greater than 100%.
eligible = matched[
    matched["harvested"]
    & pd.to_numeric(matched["s11fq13"], errors="coerce").eq(1)
    & matched["crop_share_pct"].between(0, 100)
    & matched["plot_share_sum_pct"].le(100)
].copy()

orchard_harvested = matched[
    matched["harvested"]
    & pd.to_numeric(matched["s11fq13"], errors="coerce").eq(1)
].copy()


def numeric(series):
    return pd.to_numeric(series, errors="coerce")


def print_labels(meta, variable):
    print(f"\n{variable}")
    print("Variable label:", meta.column_names_to_labels.get(variable, ""))
    labels = meta.variable_value_labels.get(variable, {})
    if labels:
        for code, label in sorted(labels.items(), key=lambda x: str(x[0])):
            print(f"  {code}: {label}")
    else:
        print("  No value labels recorded.")


print("=" * 88)
print("1. SOURCE VARIABLE LABELS AND UNIT CODE LABELS")
print("=" * 88)

for variable in [
    "sa3iiiq17",
    "sa3iiiq23a",
    "sa3iiiq23b",
    "sa3iiiq23c",
    "sa3iiiq23_conv",
]:
    print_labels(hmeta, variable)

print("\n" + "=" * 88)
print("2. AUDIT POPULATION")
print("=" * 88)

print("All tree harvest records:", len(harvest))
print("Strictly matched harvest records:", len(matched))
print("Strictly matched harvested records:", int(matched["harvested"].sum()))
print("Strictly matched orchard harvested records:", len(orchard_harvested))
print("Provisional clean-area harvested records:", len(eligible))

print("\n" + "=" * 88)
print("3. CONVERSION FACTOR QUALITY")
print("=" * 88)

for name, frame in [
    ("All strictly matched orchard harvests", orchard_harvested),
    ("Provisional clean-area harvests", eligible),
]:
    factor = numeric(frame["sa3iiiq23_conv"])
    quantity = numeric(frame["sa3iiiq23a"])

    print(f"\n{name}:")
    print("Records:", len(frame))
    print("Quantity present:", int(quantity.notna().sum()))
    print("Conversion factor present:", int(factor.notna().sum()))
    print("Missing factor:", int(factor.isna().sum()))
    print("Zero factor:", int(factor.eq(0).sum()))
    print("Negative factor:", int(factor.lt(0).sum()))

    print("\nFactor descriptive statistics:")
    print(factor.describe().to_string())

print("\n" + "=" * 88)
print("4. UNIT CODE AND CONVERSION FACTOR COMBINATIONS")
print("=" * 88)

audit = eligible.copy()
audit["quantity"] = numeric(audit["sa3iiiq23a"])
audit["unit_code"] = numeric(audit["sa3iiiq23b"])
audit["size_code"] = numeric(audit["sa3iiiq23c"])
audit["conversion_factor"] = numeric(audit["sa3iiiq23_conv"])

grouped = (
    audit.groupby(
        ["unit_code", "size_code", "conversion_factor"],
        dropna=False
    )
    .agg(
        records=("cropcode", "size"),
        crop_codes=("cropcode", lambda x: ",".join(
            map(str, sorted(x.dropna().unique()))
        )),
        quantity_min=("quantity", "min"),
        quantity_median=("quantity", "median"),
        quantity_max=("quantity", "max"),
    )
    .reset_index()
    .sort_values(["unit_code", "size_code", "conversion_factor"])
)

print(grouped.to_string(index=False))

print("\n" + "=" * 88)
print("5. FACTOR DISTRIBUTION BY UNIT CODE")
print("=" * 88)

unit_summary = (
    audit.groupby("unit_code", dropna=False)
    .agg(
        records=("cropcode", "size"),
        distinct_sizes=("size_code", "nunique"),
        distinct_factors=("conversion_factor", "nunique"),
        missing_factors=("conversion_factor", lambda x: int(x.isna().sum())),
        min_factor=("conversion_factor", "min"),
        median_factor=("conversion_factor", "median"),
        max_factor=("conversion_factor", "max"),
    )
    .reset_index()
    .sort_values("unit_code")
)

print(unit_summary.to_string(index=False))

print("\n" + "=" * 88)
print("6. RECORDS WITH MISSING OR INVALID CONVERSION FACTORS")
print("=" * 88)

invalid = audit[
    audit["conversion_factor"].isna()
    | audit["conversion_factor"].le(0)
]

print("Invalid-factor records:", len(invalid))

if not invalid.empty:
    columns = CROP_KEYS + [
        "sa3iiiq23a", "sa3iiiq23b",
        "sa3iiiq23c", "sa3iiiq23_conv"
    ]
    print(invalid[columns].to_string(index=False))

print("\nAUDIT COMPLETE")
print("No source data modified. No conversion assumptions applied.")
