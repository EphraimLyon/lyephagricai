from pathlib import Path
import json

import numpy as np
import pandas as pd
import pyreadstat


ROOT = Path(__file__).resolve().parent
BASE = ROOT / "data/raw/external/ghs_wave5_stata_v03"
OUT = ROOT / "data/processed"

FIELD_FILE = "secta3i_harvestw5.dta"
TREE_FILE = "secta3iii_harvestw5.dta"
ROSTER_FILE = "sect11f_plantingw5.dta"
AREA_FILE = "sect11a1_plantingw5.dta"

PLOT_KEYS = [
    "zone", "state", "lga", "sector", "ea", "hhid", "plotid"
]
CROP_KEYS = PLOT_KEYS + ["cropcode"]

# Respondent area units with sufficiently supported conversions.
# The derived SR_hect value is retained, not recalculated.
STANDARD_AREA_UNITS = {5, 6, 7, 8, 9}

REPORT = {
    "source": "Nigeria General Household Survey Panel, Wave 5",
    "outputs": {},
    "decisions": {
        "gps_area": "s11mq3 square metres divided by 10000, only when s11mq1 == 1",
        "self_reported_area": (
            "SR_hect accepted only for respondent area unit codes 5-9"
        ),
        "football_field_area": (
            "Unit 10 retained as an inferred value but excluded from selected area"
        ),
        "unresolved_area": (
            "GPS status yes with missing GPS measurement does not fall back to self-report"
        ),
        "quantity": (
            "Unit 1 is reported kg; unit 2 is converted from grams to kg. "
            "GHS conversion factors are retained but not applied."
        ),
        "household_disposition": (
            "secta3ii is household-level and is not used as a plot-level yield target"
        ),
    },
}


def load_dta(filename):
    path = BASE / filename
    if not path.exists():
        raise FileNotFoundError(f"Missing source file: {path}")

    df, _ = pyreadstat.read_dta(str(path))
    print(f"Loaded {filename}: {len(df):,} rows", flush=True)
    return df


def numeric(df, columns):
    for column in columns:
        if column in df.columns:
            df[column] = pd.to_numeric(df[column], errors="coerce")


def require_columns(df, columns, dataset):
    missing = sorted(set(columns) - set(df.columns))
    if missing:
        raise ValueError(
            f"{dataset} is missing required columns: {missing}"
        )


def check_unique(df, keys, dataset):
    duplicates = df.duplicated(keys, keep=False)
    count = int(duplicates.sum())

    if count:
        sample = df.loc[duplicates, keys].head(10)
        raise ValueError(
            f"{dataset} has {count} rows with duplicate join keys. "
            f"Resolve the source-key ambiguity before merging.\n"
            f"{sample.to_string(index=False)}"
        )


def prepare_area(area):
    numeric(
        area,
        [
            "s11mq1", "s11mq3", "SR_hect",
            "s11aq3_number", "s11aq3_unit",
        ],
    )

    area["gps_area_ha"] = np.where(
        area["s11mq1"].eq(1) & area["s11mq3"].gt(0),
        area["s11mq3"] / 10000,
        np.nan,
    )

    area["self_reported_area_ha"] = area["SR_hect"].where(
        area["SR_hect"].gt(0)
    )

    unit = area["s11aq3_unit"]

    standard_self_report = (
        area["self_reported_area_ha"].gt(0)
        & unit.isin(STANDARD_AREA_UNITS)
    )

    football_field = (
        area["self_reported_area_ha"].gt(0)
        & unit.eq(10)
    )

    gps_valid = (
        area["s11mq1"].eq(1)
        & area["gps_area_ha"].gt(0)
    )

    gps_missing_after_yes = (
        area["s11mq1"].eq(1)
        & ~gps_valid
    )

    area["area_source"] = "UNRESOLVED"

    area.loc[
        standard_self_report,
        "area_source",
    ] = "SELF_REPORTED_STANDARD_UNIT"

    area.loc[
        football_field,
        "area_source",
    ] = "INFERRED_FOOTBALL_FIELD_NOT_SELECTED"

    area.loc[
        gps_missing_after_yes,
        "area_source",
    ] = "GPS_REPORTED_BUT_MEASUREMENT_MISSING"

    area.loc[
        gps_valid,
        "area_source",
    ] = "GPS"

    area["selected_plot_area_ha"] = np.nan

    area.loc[
        standard_self_report,
        "selected_plot_area_ha",
    ] = area.loc[
        standard_self_report,
        "self_reported_area_ha",
    ]

    area.loc[
        gps_valid,
        "selected_plot_area_ha",
    ] = area.loc[
        gps_valid,
        "gps_area_ha",
    ]

    area["area_disagreement_factor"] = np.nan

    paired = (
        area["gps_area_ha"].gt(0)
        & area["self_reported_area_ha"].gt(0)
    )

    area.loc[paired, "area_disagreement_factor"] = (
        area.loc[paired, "gps_area_ha"]
        / area.loc[paired, "self_reported_area_ha"]
    )

    area["area_disagreement_review"] = (
        area["area_disagreement_factor"].gt(2)
        | area["area_disagreement_factor"].lt(0.5)
    )

    return area


def attach_sources(harvest, roster, area, dataset_name):
    require_columns(harvest, CROP_KEYS, dataset_name)
    require_columns(roster, CROP_KEYS, "planting roster")
    require_columns(area, PLOT_KEYS, "plot area")

    roster_columns = CROP_KEYS + [
        "s11fq2", "s11fq3", "s11fq4",
        "s11fq13", "s11fq14",
    ]

    area_columns = PLOT_KEYS + [
        "s11mq1", "s11mq3", "SR_hect",
        "s11aq3_number", "s11aq3_unit",
        "gps_area_ha", "self_reported_area_ha",
        "area_source", "selected_plot_area_ha",
        "area_disagreement_factor", "area_disagreement_review",
    ]

    roster_part = roster[roster_columns].copy()
    area_part = area[area_columns].copy()

    result = harvest.merge(
        roster_part,
        on=CROP_KEYS,
        how="left",
        indicator="roster_merge",
        validate="many_to_one",
    )

    result["strict_roster_match"] = result["roster_merge"].eq("both")

    result = result.merge(
        area_part,
        on=PLOT_KEYS,
        how="left",
        indicator="area_merge",
        validate="many_to_one",
    )

    result["strict_area_match"] = result["area_merge"].eq("both")

    result["area_source"] = result["area_source"].fillna(
        "NO_STRICT_PLOT_AREA_MATCH"
    )

    result["area_disagreement_review"] = (
        result["area_disagreement_review"].fillna(False)
    )

    result["selected_plot_area_ha"] = pd.to_numeric(
        result["selected_plot_area_ha"], errors="coerce"
    )

    result["gps_area_ha"] = pd.to_numeric(
        result["gps_area_ha"], errors="coerce"
    )

    result["self_reported_area_ha"] = pd.to_numeric(
        result["self_reported_area_ha"], errors="coerce"
    )

    result["source_dataset"] = dataset_name

    return result


def prepare_quantity(
    df,
    quantity_col,
    unit_col,
    factor_col,
    output_prefix,
):
    numeric(df, [quantity_col, unit_col, factor_col])

    quantity = df[quantity_col]
    unit = df[unit_col]
    factor = df[factor_col]

    kg = unit.eq(1) & quantity.gt(0)
    grams = unit.eq(2) & quantity.gt(0)

    df[f"{output_prefix}_quantity_kg"] = np.nan

    df.loc[kg, f"{output_prefix}_quantity_kg"] = quantity[kg]

    df.loc[grams, f"{output_prefix}_quantity_kg"] = (
        quantity[grams] / 1000
    )

    df[f"{output_prefix}_quantity_status"] = "UNRESOLVED_UNIT"

    df.loc[
        kg,
        f"{output_prefix}_quantity_status",
    ] = "REPORTED_KG"

    df.loc[
        grams,
        f"{output_prefix}_quantity_status",
    ] = "GRAMS_CONVERTED_TO_KG"

    df.loc[
        quantity.isna(),
        f"{output_prefix}_quantity_status",
    ] = "MISSING_QUANTITY"

    df.loc[
        quantity.notna() & quantity.le(0),
        f"{output_prefix}_quantity_status",
    ] = "NON_POSITIVE_QUANTITY"

    df[f"{output_prefix}_conversion_factor"] = factor

    # The factor is deliberately not multiplied into the quantity.
    df[f"{output_prefix}_factor_review"] = (
        factor.notna() & ~np.isclose(factor, 1, equal_nan=False)
    )

    return df


def build_field_dataset(harvest, roster, area):
    print("\nPreparing field crops...", flush=True)

    df = attach_sources(harvest, roster, area, "field_crop")

    numeric(
        df,
        [
            "sa3iq3", "sa3iq6", "sa3iq8",
            "s11fq3",
        ],
    )

    df = prepare_quantity(
        df,
        "sa3iq9a",
        "sa3iq9b",
        "sa3iq9_conv",
        "field",
    )

    df["crop_share_pct"] = df["s11fq3"]

    valid_share = df["crop_share_pct"].between(0, 100)

    df["crop_area_ha"] = np.nan

    crop_area_valid = (
        df["strict_roster_match"]
        & df["strict_area_match"]
        & df["selected_plot_area_ha"].gt(0)
        & valid_share
    )

    df.loc[crop_area_valid, "crop_area_ha"] = (
        df.loc[crop_area_valid, "selected_plot_area_ha"]
        * df.loc[crop_area_valid, "crop_share_pct"]
        / 100
    )

    df["harvested"] = df["sa3iq3"].eq(1)

    df["harvest_area_pct"] = np.nan

    full_area = df["harvested"] & df["sa3iq6"].eq(2)
    partial_area = df["harvested"] & df["sa3iq6"].eq(1)

    df.loc[full_area, "harvest_area_pct"] = 100

    valid_partial_pct = (
        partial_area & df["sa3iq8"].between(0, 100)
    )

    df.loc[
        valid_partial_pct,
        "harvest_area_pct",
    ] = df.loc[
        valid_partial_pct,
        "sa3iq8",
    ]

    df["harvest_area_contradiction"] = (
        partial_area & df["sa3iq8"].eq(100)
    )

    df["harvested_area_ha"] = (
        df["crop_area_ha"] * df["harvest_area_pct"] / 100
    )

    df["yield_kg_ha_candidate"] = (
        df["field_quantity_kg"] / df["harvested_area_ha"]
    )

    eligible = (
        df["harvested"]
        & df["field_quantity_kg"].gt(0)
        & df["harvested_area_ha"].gt(0)
        & ~df["harvest_area_contradiction"]
    )

    df["primary_yield_eligible"] = eligible
    df["yield_kg_ha"] = df["yield_kg_ha_candidate"].where(eligible)

    df["preprocessing_status"] = "REVIEW_REQUIRED"

    df.loc[
        ~df["harvested"],
        "preprocessing_status",
    ] = "NOT_HARVESTED"

    df.loc[
        eligible,
        "preprocessing_status",
    ] = "CANDIDATE_READY_FOR_MODEL_REVIEW"

    df.loc[
        df["harvested"] & df["field_quantity_kg"].isna(),
        "preprocessing_status",
    ] = "HARVESTED_QUANTITY_UNRESOLVED"

    df.loc[
        df["harvested"] & df["harvested_area_ha"].isna(),
        "preprocessing_status",
    ] = "HARVESTED_AREA_UNRESOLVED"

    df.loc[
        df["harvest_area_contradiction"],
        "preprocessing_status",
    ] = "HARVEST_AREA_CONTRADICTION"

    return df


def build_tree_dataset(harvest, roster, area):
    print("\nPreparing permanent crops...", flush=True)

    df = attach_sources(harvest, roster, area, "permanent_crop")

    numeric(
        df,
        [
            "sa3iiiq17", "s11fq2",
            "s11fq13", "s11fq14",
        ],
    )

    df = prepare_quantity(
        df,
        "sa3iiiq23a",
        "sa3iiiq23b",
        "sa3iiiq23_conv",
        "tree",
    )

    # Evaluate orchard crop shares using the complete tree-crop roster,
    # not only the subset that appears in the harvest file.
    tree_roster = roster.loc[
        roster["s11fq2"].eq(2)
        & roster["s11fq13"].eq(1)
    ].copy()

    numeric(tree_roster, ["s11fq14"])

    tree_roster["share_valid"] = (
        tree_roster["s11fq14"].between(0, 100)
    )

    share_summary = (
        tree_roster.groupby(PLOT_KEYS, dropna=False)
        .agg(
            orchard_crop_count=("cropcode", "size"),
            valid_share_count=("share_valid", "sum"),
            orchard_share_sum_pct=("s11fq14", "sum"),
        )
        .reset_index()
    )

    share_summary["orchard_shares_complete"] = (
        share_summary["orchard_crop_count"]
        .eq(share_summary["valid_share_count"])
    )

    share_summary["orchard_shares_within_100"] = (
        share_summary["orchard_share_sum_pct"].le(100)
    )

    share_summary["orchard_allocation_valid"] = (
        share_summary["orchard_shares_complete"]
        & share_summary["orchard_shares_within_100"]
    )

    df = df.merge(
        share_summary,
        on=PLOT_KEYS,
        how="left",
        validate="many_to_one",
    )

    df["crop_share_pct"] = df["s11fq14"]

    valid_share = df["crop_share_pct"].between(0, 100)

    orchard = df["s11fq13"].eq(1)

    allocation_valid = (
        df["orchard_allocation_valid"].fillna(False)
    )

    df["crop_area_ha"] = np.nan

    crop_area_valid = (
        df["strict_roster_match"]
        & df["strict_area_match"]
        & orchard
        & valid_share
        & allocation_valid
        & df["selected_plot_area_ha"].gt(0)
    )

    df.loc[crop_area_valid, "crop_area_ha"] = (
        df.loc[crop_area_valid, "selected_plot_area_ha"]
        * df.loc[crop_area_valid, "crop_share_pct"]
        / 100
    )

    df["harvested"] = df["sa3iiiq17"].eq(1)

    df["harvested_area_ha"] = df["crop_area_ha"]

    df["yield_kg_ha_candidate"] = (
        df["tree_quantity_kg"] / df["harvested_area_ha"]
    )

    eligible = (
        df["harvested"]
        & df["tree_quantity_kg"].gt(0)
        & df["harvested_area_ha"].gt(0)
    )

    df["primary_yield_eligible"] = eligible
    df["yield_kg_ha"] = df["yield_kg_ha_candidate"].where(eligible)

    df["preprocessing_status"] = "REVIEW_REQUIRED"

    df.loc[
        ~df["harvested"],
        "preprocessing_status",
    ] = "NOT_HARVESTED"

    df.loc[
        eligible,
        "preprocessing_status",
    ] = "CANDIDATE_READY_FOR_MODEL_REVIEW"

    df.loc[
        df["harvested"] & df["tree_quantity_kg"].isna(),
        "preprocessing_status",
    ] = "HARVESTED_QUANTITY_UNRESOLVED"

    df.loc[
        df["harvested"] & df["harvested_area_ha"].isna(),
        "preprocessing_status",
    ] = "HARVESTED_AREA_UNRESOLVED"

    df["orchard_share_over_100"] = (
        df["orchard_share_sum_pct"].gt(100)
    )

    df["orchard_share_incomplete"] = (
        df["orchard_shares_complete"].eq(False)
    )

    return df


def summarize(name, df):
    return {
        "records": int(len(df)),
        "strict_roster_matches": int(df["strict_roster_match"].sum()),
        "strict_area_matches": int(df["strict_area_match"].sum()),
        "harvested_records": int(df["harvested"].sum()),
        "records_with_selected_plot_area": int(
            df["selected_plot_area_ha"].gt(0).sum()
        ),
        "records_with_crop_area": int(df["crop_area_ha"].gt(0).sum()),
        "records_with_quantity_kg": int(
            df[
                "field_quantity_kg" if name == "field_crop"
                else "tree_quantity_kg"
            ].gt(0).sum()
        ),
        "primary_yield_eligible": int(
            df["primary_yield_eligible"].sum()
        ),
        "unresolved_quantity": int(
            df[
                "field_quantity_kg" if name == "field_crop"
                else "tree_quantity_kg"
            ].isna().sum()
        ),
        "area_source_counts": {
            str(key): int(value)
            for key, value in df["area_source"].value_counts(
                dropna=False
            ).items()
        },
        "preprocessing_status_counts": {
            str(key): int(value)
            for key, value in df["preprocessing_status"].value_counts(
                dropna=False
            ).items()
        },
    }


def main():
    OUT.mkdir(parents=True, exist_ok=True)

    field = load_dta(FIELD_FILE)
    tree = load_dta(TREE_FILE)
    roster = load_dta(ROSTER_FILE)
    area = load_dta(AREA_FILE)

    require_columns(roster, CROP_KEYS + [
        "s11fq2", "s11fq3", "s11fq4", "s11fq13", "s11fq14"
    ], "planting roster")

    require_columns(area, PLOT_KEYS + [
        "s11mq1", "s11mq3", "SR_hect",
        "s11aq3_number", "s11aq3_unit",
    ], "plot area")

    check_unique(roster, CROP_KEYS, "planting roster")
    check_unique(area, PLOT_KEYS, "plot area")

    area = prepare_area(area)

    field_result = build_field_dataset(field, roster, area)
    tree_result = build_tree_dataset(tree, roster, area)

    field_path = OUT / "field_crop_preprocessed.csv"
    tree_path = OUT / "permanent_crop_preprocessed.csv"
    report_path = OUT / "ghs_wave5_processing_report.json"

    field_result.to_csv(field_path, index=False)
    tree_result.to_csv(tree_path, index=False)

    REPORT["outputs"]["field_crop"] = summarize(
        "field_crop", field_result
    )
    REPORT["outputs"]["permanent_crop"] = summarize(
        "permanent_crop", tree_result
    )

    REPORT["area_source_audit"] = {
        str(key): int(value)
        for key, value in area["area_source"].value_counts(
            dropna=False
        ).items()
    }

    REPORT["source_rows"] = {
        "field_harvest": int(len(field)),
        "permanent_harvest": int(len(tree)),
        "planting_roster": int(len(roster)),
        "plot_area": int(len(area)),
    }

    with report_path.open("w", encoding="utf-8") as handle:
        json.dump(REPORT, handle, indent=2)

    print("\nPREPROCESSING COMPLETE", flush=True)
    print(f"Field output: {field_path}", flush=True)
    print(f"Permanent-crop output: {tree_path}", flush=True)
    print(f"Report: {report_path}", flush=True)

    print("\nFIELD CROP SUMMARY")
    print(json.dumps(REPORT["outputs"]["field_crop"], indent=2))

    print("\nPERMANENT CROP SUMMARY")
    print(json.dumps(REPORT["outputs"]["permanent_crop"], indent=2))


if __name__ == "__main__":
    main()
