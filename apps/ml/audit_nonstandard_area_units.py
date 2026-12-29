from pathlib import Path

import pandas as pd
import pyreadstat


BASE = Path(
    "apps/ml/data/raw/external/ghs_wave5_stata_v03"
)

AREA_FILE = BASE / "sect11a1_plantingw5.dta"
CROP_FILE = BASE / "sect11f_plantingw5.dta"

PLOT_KEYS = [
    "zone", "state", "lga", "sector",
    "ea", "hhid", "plotid"
]


def heading(title):
    print("\n" + "=" * 79)
    print(title)
    print("=" * 79)


def main():
    area, _ = pyreadstat.read_dta(str(AREA_FILE))
    crops, _ = pyreadstat.read_dta(str(CROP_FILE))

    required_area = PLOT_KEYS + [
        "s11aq3_number", "s11aq3_unit", "SR_hect"
    ]
    required_crop = PLOT_KEYS + ["cropcode"]

    for col in required_area:
        if col not in area.columns:
            raise ValueError(f"Missing area column: {col}")

    for col in required_crop:
        if col not in crops.columns:
            raise ValueError(f"Missing crop column: {col}")

    # Build stable plot identifiers for counting.
    area["plot_id"] = area[PLOT_KEYS].astype(str).agg("|".join, axis=1)
    crops["plot_id"] = crops[PLOT_KEYS].astype(str).agg("|".join, axis=1)

    # Keep only heaps, ridges and stands.
    nonstandard = area[
        area["s11aq3_unit"].isin([1, 2, 3])
    ].copy()

    # Verify that area data has one record per plot.
    duplicate_area = area[
        area.duplicated(PLOT_KEYS, keep=False)
    ]

    heading("1. SOURCE AND KEY VALIDATION")
    print("Area records:", len(area))
    print("Crop records:", len(crops))
    print("Duplicate area plot-key rows:", len(duplicate_area))
    print("Unique area plots:", area["plot_id"].nunique())
    print("Unique crop plots:", crops["plot_id"].nunique())
    print("Missing crop codes:", crops["cropcode"].isna().sum())

    if len(duplicate_area):
        print("\nDuplicate area records:")
        print(duplicate_area[PLOT_KEYS].head(20).to_string(index=False))
        raise ValueError("Resolve duplicate area plot keys before continuing.")

    # Count crops recorded on each plot.
    crop_counts = (
        crops.groupby("plot_id")
        .agg(
            crop_record_count=("cropcode", "size"),
            distinct_crop_count=("cropcode", "nunique"),
            crop_codes=(
                "cropcode",
                lambda x: ",".join(
                    sorted(x.dropna().astype(int).astype(str).unique())
                )
            ),
        )
        .reset_index()
    )

    # Merge plot-level area to crop counts.
    plot_audit = nonstandard.merge(
        crop_counts,
        on="plot_id",
        how="left",
        validate="one_to_one",
        indicator=True,
    )

    plot_audit["crop_record_count"] = (
        plot_audit["crop_record_count"].fillna(0).astype(int)
    )
    plot_audit["distinct_crop_count"] = (
        plot_audit["distinct_crop_count"].fillna(0).astype(int)
    )

    heading("2. NON-STANDARD AREA PLOT COUNTS")
    summary = (
        plot_audit.groupby("s11aq3_unit")
        .agg(
            unique_plots=("plot_id", "nunique"),
            plots_linked_to_crops=(
                "_merge", lambda x: (x == "both").sum()
            ),
            plots_without_crop_records=(
                "_merge", lambda x: (x == "left_only").sum()
            ),
            plots_with_multiple_crop_records=(
                "crop_record_count", lambda x: (x > 1).sum()
            ),
            plots_with_multiple_distinct_crops=(
                "distinct_crop_count", lambda x: (x > 1).sum()
            ),
            total_crop_records=("crop_record_count", "sum"),
        )
        .reset_index()
    )
    print(summary.to_string(index=False))

    heading("3. CROP-COUNT DISTRIBUTION BY AREA UNIT")
    distribution = (
        plot_audit.groupby(
            ["s11aq3_unit", "crop_record_count"]
        )
        .size()
        .rename("plot_count")
        .reset_index()
        .sort_values(["s11aq3_unit", "crop_record_count"])
    )
    print(distribution.to_string(index=False))

    heading("4. CROP-SPECIFIC COUNTS")
    matched = crops.merge(
        nonstandard[
            PLOT_KEYS + ["plot_id", "s11aq3_unit", "s11aq3_number", "SR_hect"]
        ],
        on=PLOT_KEYS,
        how="inner",
        validate="many_to_one",
    )

    matched["plot_id"] = matched[PLOT_KEYS].astype(str).agg("|".join, axis=1)

    crop_summary = (
        matched.groupby(["s11aq3_unit", "cropcode"])
        .agg(
            crop_records=("cropcode", "size"),
            unique_plots=("plot_id", "nunique"),
            unique_states=("state", "nunique"),
        )
        .reset_index()
        .sort_values(
            ["s11aq3_unit", "unique_plots"],
            ascending=[True, False],
        )
    )
    print(crop_summary.to_string(index=False))

    heading("5. EXAMPLE PLOTS WITH MULTIPLE DISTINCT CROPS")
    examples = plot_audit[
        (plot_audit["distinct_crop_count"] > 1)
    ].copy()

    examples = examples[
        PLOT_KEYS + [
            "s11aq3_unit",
            "s11aq3_number",
            "SR_hect",
            "crop_record_count",
            "distinct_crop_count",
            "crop_codes",
        ]
    ]

    print("Plots with multiple distinct crops:", len(examples))
    print(examples.head(40).to_string(index=False))

    heading("6. AREA RECORDS NOT LINKED TO CROP RECORDS")
    unmatched = plot_audit[plot_audit["_merge"] == "left_only"]

    print("Unmatched non-standard plots:", len(unmatched))
    print(
        unmatched[
            PLOT_KEYS + ["s11aq3_unit", "s11aq3_number", "SR_hect"]
        ].head(30).to_string(index=False)
    )

    heading("7. AUDIT COMPLETE")
    print("This audit only counts and links records.")
    print("No area allocation or conversion factors were applied.")
    print("No source data was modified.")


if __name__ == "__main__":
    main()
