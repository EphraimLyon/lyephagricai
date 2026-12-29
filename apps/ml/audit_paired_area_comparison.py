import pyreadstat
import pandas as pd
import numpy as np

path = "apps/ml/data/raw/external/ghs_wave5_stata_v03/sect11a1_plantingw5.dta"

a, _ = pyreadstat.read_dta(path)

keys = ["zone", "state", "lga", "sector", "ea", "hhid", "plotid"]

a["gps_ha"] = pd.to_numeric(
    a["s11mq3"], errors="coerce"
) / 10000

a["reported_ha"] = pd.to_numeric(
    a["SR_hect"], errors="coerce"
)

both = a[
    a["gps_ha"].gt(0) &
    a["reported_ha"].gt(0)
].copy()

both["difference_ha"] = both["gps_ha"] - both["reported_ha"]

both["gps_to_reported_ratio"] = (
    both["gps_ha"] / both["reported_ha"]
)

print("PAIRED RECORDS:", len(both))

print("\nPAIRED DIFFERENCE SUMMARY")
print(both["difference_ha"].describe(
    percentiles=[.01, .05, .25, .5, .75, .95, .99]
))

print("\nGPS / SELF-REPORTED RATIO")
print(both["gps_to_reported_ratio"].describe(
    percentiles=[.01, .05, .25, .5, .75, .95, .99]
))

print("\nRELATIVE AGREEMENT")

ratio = both["gps_to_reported_ratio"]

for threshold in [0.25, 0.50, 0.75]:
    agreement = ratio.between(
        1 - threshold, 1 + threshold
    )

    print(
        f"Within {threshold:.0%} of reported area: "
        f"{agreement.sum()} ({agreement.mean():.1%})"
    )

print("\nLARGEST SELF-REPORTED AREAS")

print(
    both.sort_values("reported_ha", ascending=False)[
        keys + ["gps_ha", "reported_ha", "gps_to_reported_ratio"]
    ].head(20).to_string(index=False)
)

print("\nLARGEST GPS/REPORTED DISAGREEMENTS")

print(
    both.assign(
        log_difference=np.abs(
            np.log(both["gps_to_reported_ratio"])
        )
    ).sort_values(
        "log_difference", ascending=False
    )[
        keys + ["gps_ha", "reported_ha", "gps_to_reported_ratio"]
    ].head(20).to_string(index=False)
)

print("\nAUDIT COMPLETE. ORIGINAL DATA UNCHANGED.")

