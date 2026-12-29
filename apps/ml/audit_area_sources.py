import pyreadstat
import pandas as pd
import numpy as np

path = "apps/ml/data/raw/external/ghs_wave5_stata_v03/sect11a1_plantingw5.dta"

print("Loading GHS Wave 5 data...", flush=True)

a, _ = pyreadstat.read_dta(path)

print(f"Loaded {len(a)} records.", flush=True)

gps = pd.to_numeric(a["s11mq3"], errors="coerce")
reported = pd.to_numeric(a["SR_hect"], errors="coerce")

a["area_source"] = np.select(
    [
        gps.gt(0),
        gps.isna() & reported.gt(0),
    ],
    [
        "GPS",
        "SELF_REPORTED",
    ],
    default="MISSING_OR_INVALID"
)

a["area_hectares"] = np.where(
    a["area_source"].eq("GPS"),
    gps,
    np.where(
        a["area_source"].eq("SELF_REPORTED"),
        reported,
        np.nan
    )
)

print("\n1. AREA SOURCE DISTRIBUTION", flush=True)
print(a["area_source"].value_counts(dropna=False))

print("\n2. AREA SUMMARY", flush=True)
print(
    a.groupby("area_source")["area_hectares"]
    .agg(["count", "min", "median", "mean", "max"])
)

print("\n3. MISSING OR INVALID AREA", flush=True)

missing = a[a["area_hectares"].isna()]

print(f"Total: {len(missing)}")

print(
    missing[
        ["zone", "state", "lga", "ea", "hhid", "plotid",
         "s11mq1", "s11mq3", "SR_hect"]
    ].to_string(index=False)
)

print("\nAudit completed. Original data unchanged.", flush=True)
