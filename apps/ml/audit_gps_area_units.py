import pyreadstat
import pandas as pd

path = "apps/ml/data/raw/external/ghs_wave5_stata_v03/sect11a1_plantingw5.dta"

a, meta = pyreadstat.read_dta(path)

print("DATASET ROWS:", len(a))

print("\nVARIABLE LABELS")

for col in ["s11mq1", "s11mq1m", "s11mq3", "SR_hect"]:
    print(f"{col}: {meta.column_names_to_labels.get(col)}")

print("\nGPS AREA DESCRIPTIVE STATISTICS")

print(a["s11mq3"].describe(percentiles=[
    0.01, 0.05, 0.25, 0.50, 0.75, 0.95, 0.99
]))

print("\nRECORDS WITH BOTH AREA MEASUREMENTS")

both = a[
    a["s11mq3"].notna() &
    a["SR_hect"].notna() &
    a["SR_hect"].gt(0)
].copy()

print("Overlapping records:", len(both))

if len(both):
    both["gps_as_hectares_if_m2"] = both["s11mq3"] / 10000

    print("\nComparison assuming GPS is square metres:")

    print(
        both[[
            "s11mq3",
            "gps_as_hectares_if_m2",
            "SR_hect"
        ]].describe()
    )

    print("\nSample comparisons:")

    print(
        both[[
            "state",
            "lga",
            "hhid",
            "plotid",
            "s11mq3",
            "gps_as_hectares_if_m2",
            "SR_hect"
        ]].head(20).to_string(index=False)
    )

print("\nAudit completed. Original data unchanged.")

