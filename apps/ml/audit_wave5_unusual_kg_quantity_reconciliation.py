from pathlib import Path

import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

FIELD_FILE = BASE / "secta3i_harvestw5.dta"
DISPOSITION_FILE = BASE / "secta3ii_harvestw5.dta"

KEYS = ["zone", "state", "lga", "ea", "hhid", "cropcode"]

FIELD_COLS = KEYS + [
    "plotid",
    "sa3iq3",
    "sa3iq9a",
    "sa3iq9b",
    "sa3iq9c",
    "sa3iq9d",
    "sa3iq9_conv",
]

DISPOSITION_COLS = KEYS + [
    "sa3iiq3a",
    "sa3iiq3b",
    "sa3iiq3c",
    "sa3iiq3d",
    "sa3iiq1_conv",
]


def load_dataset(path, columns):
    if not path.exists():
        raise FileNotFoundError(f"Dataset not found: {path}")

    df, _ = pyreadstat.read_dta(
        str(path),
        usecols=columns,
    )
    return df


def matching_rows(df, key):
    mask = pd.Series(True, index=df.index)

    for column in KEYS:
        value = key[column]

        if pd.isna(value):
            mask &= df[column].isna()
        else:
            mask &= df[column].eq(value)

    return df.loc[mask].copy()


def print_section(title):
    print("\n" + "=" * 90)
    print(title)
    print("=" * 90)


def main():
    print("Loading GHS Wave 5 datasets...")

    field = load_dataset(FIELD_FILE, FIELD_COLS)
    disposition = load_dataset(DISPOSITION_FILE, DISPOSITION_COLS)

    field["sa3iq9_conv"] = pd.to_numeric(
        field["sa3iq9_conv"], errors="coerce"
    )

    field["sa3iq9a"] = pd.to_numeric(
        field["sa3iq9a"], errors="coerce"
    )

    disposition["sa3iiq1_conv"] = pd.to_numeric(
        disposition["sa3iiq1_conv"], errors="coerce"
    )

    disposition["sa3iiq3a"] = pd.to_numeric(
        disposition["sa3iiq3a"], errors="coerce"
    )

    unusual = field[
        field["sa3iq9b"].eq(1)
        & field["sa3iq9_conv"].notna()
        & field["sa3iq9_conv"].ne(1)
    ].copy()

    print_section("DATASET SUMMARY")

    print(f"Field harvest records: {len(field):,}")
    print(f"Disposition records: {len(disposition):,}")
    print(f"Unusual direct-KG field records: {len(unusual):,}")
    print(
        "Distinct household/crop combinations:",
        unusual[KEYS].drop_duplicates().shape[0],
    )

    print_section("UNUSUAL DIRECT-KG RECORDS")

    print(
        unusual[
            KEYS
            + [
                "plotid",
                "sa3iq3",
                "sa3iq9a",
                "sa3iq9b",
                "sa3iq9c",
                "sa3iq9d",
                "sa3iq9_conv",
            ]
        ].to_string(index=False)
    )

    print_section("HOUSEHOLD/CROP QUANTITY RECONCILIATION")

    unique_keys = unusual[KEYS].drop_duplicates()

    for number, (_, key) in enumerate(unique_keys.iterrows(), start=1):
        f = matching_rows(field, key)
        d = matching_rows(disposition, key)

        print("\n" + "-" * 90)
        print(f"CASE {number} OF {len(unique_keys)}")

        print(
            "Household/crop:",
            " | ".join(f"{col}={key[col]}" for col in KEYS),
        )

        print("\nFIELD-LEVEL HARVEST RECORDS")

        field_display = [
            "plotid",
            "sa3iq3",
            "sa3iq9a",
            "sa3iq9b",
            "sa3iq9c",
            "sa3iq9d",
            "sa3iq9_conv",
        ]

        print(f"Records: {len(f)}")

        if len(f):
            print(f[ field_display ].to_string(index=False))

            raw_total = f["sa3iq9a"].sum(min_count=1)
            print(f"Raw quantity sum (not converted): {raw_total}")
            print(
                "Unit codes:",
                sorted(f["sa3iq9b"].dropna().unique().tolist()),
            )
            print(
                "Conversion factors:",
                sorted(f["sa3iq9_conv"].dropna().unique().tolist()),
            )

        print("\nHOUSEHOLD-LEVEL DISPOSITION RECORDS")

        disposition_display = [
            "sa3iiq3a",
            "sa3iiq3b",
            "sa3iiq3c",
            "sa3iiq3d",
            "sa3iiq1_conv",
        ]

        print(f"Records: {len(d)}")

        if len(d):
            print(d[disposition_display].to_string(index=False))

            raw_total = d["sa3iiq3a"].sum(min_count=1)
            print(f"Raw quantity sum (not converted): {raw_total}")
            print(
                "Unit codes:",
                sorted(d["sa3iiq3b"].dropna().unique().tolist()),
            )
            print(
                "Conversion factors:",
                sorted(d["sa3iiq1_conv"].dropna().unique().tolist()),
            )
        else:
            print("No matching household-level disposition record.")

    print_section("AUDIT COMPLETE")

    print(
        "No conversion factors were applied. "
        "All quantities above are reported in their original recorded units."
    )


if __name__ == "__main__":
    main()
