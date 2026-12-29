from pathlib import Path

import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")
OUTPUT = Path("apps/ml/data/processed/wave5_mixed_unit_audit")

FIELD_FILE = BASE / "secta3i_harvestw5.dta"
DISPOSITION_FILE = BASE / "secta3ii_harvestw5.dta"

KEYS = ["zone", "state", "lga", "ea", "hhid", "cropcode"]

FIELD_QTY = "sa3iq9a"
FIELD_UNIT = "sa3iq9b"
FIELD_FACTOR = "sa3iq9_conv"

DISP_QTY = "sa3iiq3a"
DISP_UNIT = "sa3iiq3b"
DISP_FACTOR = "sa3iiq1_conv"


def load_data():
    print("Loading GHS Wave 5 datasets...")

    field, _ = pyreadstat.read_dta(FIELD_FILE)
    disposition, _ = pyreadstat.read_dta(DISPOSITION_FILE)

    required_field = KEYS + [
        "plotid", "sa3iq3",
        FIELD_QTY, FIELD_UNIT, FIELD_FACTOR
    ]

    required_disp = KEYS + [
        DISP_QTY, DISP_UNIT, DISP_FACTOR
    ]

    for col in required_field:
        if col not in field.columns:
            raise ValueError(f"Missing field column: {col}")

    for col in required_disp:
        if col not in disposition.columns:
            raise ValueError(f"Missing disposition column: {col}")

    # Only records reporting harvested crops.
    field = field[field["sa3iq3"] == 1].copy()

    return field, disposition


def prepare_data(field, disposition):
    for col in [FIELD_QTY, FIELD_FACTOR]:
        field[col] = pd.to_numeric(field[col], errors="coerce")

    for col in [DISP_QTY, DISP_FACTOR]:
        disposition[col] = pd.to_numeric(
            disposition[col], errors="coerce"
        )

    # Preserve each record's own conversion factor.
    field["field_quantity_kg"] = (
        field[FIELD_QTY] * field[FIELD_FACTOR]
    )

    disposition["disposition_quantity_kg"] = (
        disposition[DISP_QTY] * disposition[DISP_FACTOR]
    )

    return field, disposition


def aggregate_field(field):
    records = []

    for key, group in field.groupby(KEYS, dropna=False):
        units = sorted(
            group[FIELD_UNIT].dropna().unique().tolist(),
            key=str
        )

        factors_missing = group[FIELD_FACTOR].isna().any()

        converted = (
            group["field_quantity_kg"].sum(min_count=1)
            if not factors_missing
            else float("nan")
        )

        record = dict(zip(KEYS, key))

        record.update({
            "field_record_count": len(group),
            "field_plot_count": group["plotid"].nunique(),
            "field_unit_codes": str(units),
            "field_unit_count": len(units),
            "field_raw_quantity_sum": group[FIELD_QTY].sum(),
            "field_conversion_factor_missing": factors_missing,
            "field_converted_quantity_kg": converted,
            "field_missing_quantity_count": group[FIELD_QTY].isna().sum(),
            "field_conversion_factors": str(
                sorted(group[FIELD_FACTOR].dropna().unique().tolist())
            ),
        })

        records.append(record)

    return pd.DataFrame(records)


def aggregate_disposition(disposition):
    records = []

    for key, group in disposition.groupby(KEYS, dropna=False):
        units = sorted(
            group[DISP_UNIT].dropna().unique().tolist(),
            key=str
        )

        factors_missing = group[DISP_FACTOR].isna().any()

        converted = (
            group["disposition_quantity_kg"].sum(min_count=1)
            if not factors_missing
            else float("nan")
        )

        record = dict(zip(KEYS, key))

        record.update({
            "disposition_record_count": len(group),
            "disposition_unit_codes": str(units),
            "disposition_unit_count": len(units),
            "disposition_raw_quantity_sum": group[DISP_QTY].sum(),
            "disposition_conversion_factor_missing": factors_missing,
            "disposition_converted_quantity_kg": converted,
            "disposition_missing_quantity_count": group[DISP_QTY].isna().sum(),
            "disposition_conversion_factors": str(
                sorted(group[DISP_FACTOR].dropna().unique().tolist())
            ),
        })

        records.append(record)

    return pd.DataFrame(records)


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)

    field, disposition = load_data()
    field, disposition = prepare_data(field, disposition)

    field_summary = aggregate_field(field)
    disposition_summary = aggregate_disposition(disposition)

    # Identify household/crop combinations with multiple
    # field-level unit codes.
    mixed = field_summary[
        field_summary["field_unit_count"] > 1
    ].copy()

    result = mixed.merge(
        disposition_summary,
        on=KEYS,
        how="left",
        indicator=True
    )

    result["disposition_match"] = result["_merge"].eq("both")
    result.drop(columns="_merge", inplace=True)

    result["quantity_difference_kg"] = (
        result["field_converted_quantity_kg"]
        - result["disposition_converted_quantity_kg"]
    )

    result["absolute_difference_kg"] = (
        result["quantity_difference_kg"].abs()
    )

    result["reconciliation_status"] = "REVIEW"

    missing = (
        result["field_conversion_factor_missing"].fillna(True)
        | result["disposition_conversion_factor_missing"].fillna(True)
        | result["field_converted_quantity_kg"].isna()
        | result["disposition_converted_quantity_kg"].isna()
    )

    result.loc[~result["disposition_match"], "reconciliation_status"] = (
        "NO_DISPOSITION_MATCH"
    )

    result.loc[
        result["disposition_match"] & missing,
        "reconciliation_status"
    ] = "MISSING_CONVERSION_OR_QUANTITY"

    valid = result["disposition_match"] & ~missing

    result.loc[
        valid & result["absolute_difference_kg"].le(0.01),
        "reconciliation_status"
    ] = "MATCH_WITHIN_0.01_KG"

    result.loc[
        valid & result["absolute_difference_kg"].gt(0.01),
        "reconciliation_status"
    ] = "QUANTITY_DISCREPANCY"

    # Export household-level reconciliation.
    summary_path = OUTPUT / "mixed_unit_household_reconciliation.csv"
    result.to_csv(summary_path, index=False)

    # Export underlying field records for independent inspection.
    field_details = field.merge(
        mixed[KEYS],
        on=KEYS,
        how="inner"
    )

    field_path = OUTPUT / "mixed_unit_field_records.csv"
    field_details.to_csv(field_path, index=False)

    # Export matching disposition records.
    disposition_details = disposition.merge(
        mixed[KEYS],
        on=KEYS,
        how="inner"
    )

    disposition_path = OUTPUT / "mixed_unit_disposition_records.csv"
    disposition_details.to_csv(disposition_path, index=False)

    print("\n" + "=" * 90)
    print("MIXED-UNIT HOUSEHOLD RECONCILIATION")
    print("=" * 90)

    print(f"Harvested field records: {len(field):,}")
    print(f"Disposition records: {len(disposition):,}")
    print(f"Distinct household/crop combinations: {len(field_summary):,}")
    print(f"Mixed-unit household/crop combinations: {len(mixed):,}")

    print("\nRECONCILIATION STATUS")
    print(result["reconciliation_status"].value_counts(dropna=False))

    print("\nHOUSEHOLD-LEVEL RESULTS")

    columns = KEYS + [
        "field_record_count",
        "field_unit_codes",
        "field_raw_quantity_sum",
        "field_converted_quantity_kg",
        "disposition_record_count",
        "disposition_unit_codes",
        "disposition_raw_quantity_sum",
        "disposition_converted_quantity_kg",
        "quantity_difference_kg",
        "reconciliation_status",
    ]

    print(result[columns].to_string(index=False))

    print("\nEXPORTS")
    print(summary_path)
    print(field_path)
    print(disposition_path)

    print("\nAUDIT COMPLETE")
    print("No source data or training dataset was modified.")


if __name__ == "__main__":
    main()
