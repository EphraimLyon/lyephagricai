from pathlib import Path
import pandas as pd
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

FILES = {
    "field": {
        "file": "secta3i_harvestw5.dta",
        "unit": "sa3iq9b",
        "factor": "sa3iq9_conv",
    },
    "disposition": {
        "file": "secta3ii_harvestw5.dta",
        "unit": "sa3iiq3b",
        "factor": "sa3iiq1_conv",
    },
}

KEYS = ["zone", "state", "lga", "ea", "hhid", "cropcode"]


def load_dataset(name, config):
    df, meta = pyreadstat.read_dta(str(BASE / config["file"]))

    print(f"\n{name.upper()} VARIABLE DEFINITIONS")
    print("-" * 80)

    for variable, label in zip(meta.column_names, meta.column_labels):
        if variable.startswith(("sa3iq9", "sa3iiq1", "sa3iiq3")):
            print(f"{variable}: {label}")

    required = KEYS + [config["unit"], config["factor"]]
    missing = [c for c in required if c not in df.columns]

    if missing:
        raise ValueError(f"{name}: missing required columns: {missing}")

    for col in [config["unit"], config["factor"]]:
        df[col] = pd.to_numeric(df[col], errors="coerce")

    unusual = df[
        df[config["unit"]].eq(1)
        & df[config["factor"]].notna()
        & (df[config["factor"]] - 1).abs().gt(1e-9)
    ].copy()

    unusual["dataset"] = name

    print(f"\n{name.upper()} unusual kilogram records: {len(unusual)}")

    print(
        unusual[
            KEYS + [config["unit"], config["factor"]]
        ].to_string(index=False)
    )

    return unusual


def main():
    field = load_dataset("field", FILES["field"])
    disposition = load_dataset("disposition", FILES["disposition"])

    print("\n" + "=" * 90)
    print("EXACT HOUSEHOLD/CROP MATCHING")
    print("=" * 90)

    field_group = (
        field.groupby(KEYS, dropna=False)
        .agg(
            field_factors=("sa3iq9_conv", lambda x: sorted(x.unique())),
            field_records=("sa3iq9_conv", "size"),
        )
        .reset_index()
    )

    disposition_group = (
        disposition.groupby(KEYS, dropna=False)
        .agg(
            disposition_factors=(
                "sa3iiq1_conv", lambda x: sorted(x.unique())
            ),
            disposition_records=("sa3iiq1_conv", "size"),
        )
        .reset_index()
    )

    comparison = field_group.merge(
        disposition_group,
        on=KEYS,
        how="outer",
        indicator=True,
    )

    print("\nMatch status:")
    print(comparison["_merge"].value_counts().to_string())

    matched = comparison[comparison["_merge"] == "both"].copy()

    print("\nMatched unusual-factor households:")
    if matched.empty:
        print("No exact household/crop matches.")
    else:
        matched["factor_agrees"] = matched.apply(
            lambda row: row["field_factors"]
            == row["disposition_factors"],
            axis=1,
        )

        print(
            matched[
                KEYS + [
                    "field_factors",
                    "field_records",
                    "disposition_factors",
                    "disposition_records",
                    "factor_agrees",
                ]
            ].to_string(index=False)
        )

        print("\nFactor agreement:")
        print(matched["factor_agrees"].value_counts().to_string())

    print("\n" + "=" * 90)
    print("SUMMARY")
    print("=" * 90)
    print("Field unusual records:", len(field))
    print("Disposition unusual records:", len(disposition))
    print("Exact household/crop matches:", len(matched))


if __name__ == "__main__":
    main()
