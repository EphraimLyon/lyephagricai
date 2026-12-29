import pyreadstat
import pandas as pd
import numpy as np

path = "apps/ml/data/raw/external/ghs_wave5_stata_v03/sect11a1_plantingw5.dta"

a, meta = pyreadstat.read_dta(path)

number = pd.to_numeric(a["s11aq3_number"], errors="coerce")
unit = a["s11aq3_unit"]
actual = pd.to_numeric(a["SR_hect"], errors="coerce")

# Expected conversion factors based on the recorded units
factors = {
    5: 0.4,          # Acres (survey conversion)
    6: 1.0,          # Hectares
    7: 0.0001,       # Square metres
    8: 0.009290304,  # 100 x 100 square feet
    9: 0.004645152,  # 100 x 50 square feet
    10: 0.405,       # Football field (observed convention)
}

print("TOTAL RECORDS:", len(a))

print("\n1. CONVERSION AUDIT BY UNIT")

for code, factor in factors.items():

    subset = a[unit.eq(code)].copy()

    expected = (
        pd.to_numeric(
            subset["s11aq3_number"], errors="coerce"
        ) * factor
    )

    observed = pd.to_numeric(
        subset["SR_hect"], errors="coerce"
    )

    valid = expected.notna() & observed.notna()

    difference = (expected[valid] - observed[valid]).abs()

    print(f"\nUNIT CODE: {code}")
    print("Records:", len(subset))
    print("Valid comparisons:", valid.sum())

    if valid.sum():
        print("Median absolute difference:", difference.median())
        print("Maximum absolute difference:", difference.max())

        print(
            "Matches within 0.0001 ha:",
            (difference <= 0.0001).sum(),
            "/",
            len(difference)
        )

# Investigate units without a fixed conversion factor
print("\n\n2. UNITS REQUIRING FURTHER INVESTIGATION")

for code in [1, 2, 3]:

    subset = a[unit.eq(code)].copy()

    n = pd.to_numeric(
        subset["s11aq3_number"], errors="coerce"
    )

    h = pd.to_numeric(
        subset["SR_hect"], errors="coerce"
    )

    valid = n.gt(0) & h.gt(0)

    ratio = h[valid] / n[valid]

    print(f"\nUNIT CODE: {code}")
    print("Records:", len(subset))
    print("Valid records:", valid.sum())

    print(
        "Implied hectares per reported unit:"
    )
    print(ratio.describe())

    print("\nMost common implied conversion factors:")

    print(
        ratio.round(6)
        .value_counts()
        .head(15)
        .to_string()
    )

print("\n3. ORIGINAL DATA INTEGRITY")
print("Original Stata data was only read.")
print("No records were modified.")

print("\nAUDIT COMPLETE.")
