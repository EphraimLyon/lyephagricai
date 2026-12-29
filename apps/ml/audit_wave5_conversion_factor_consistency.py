from pathlib import Path
import pandas as pd
import pyreadstat
import numpy as np

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

FILES = {
    "field": (
        "secta3i_harvestw5.dta",
        ["zone", "cropcode", "sa3iq9b", "sa3iq9c", "sa3iq9_conv"],
    ),
    "disposition": (
        "secta3ii_harvestw5.dta",
        ["zone", "cropcode", "sa3iiq3b", "sa3iiq3c", "sa3iiq1_conv"],
    ),
    "tree": (
        "secta3iii_harvestw5.dta",
        ["zone", "cropcode", "sa3iiiq23b", "sa3iiiq23c", "sa3iiiq23_conv"],
    ),
}


def load_dataset(name):
    filename, columns = FILES[name]
    df, _ = pyreadstat.read_dta(str(BASE / filename))

    result = df[columns].copy()
    result.columns = [
        "zone", "cropcode", "unit", "size", "factor"
    ]

    for col in ["zone", "cropcode", "unit", "size", "factor"]:
        result[col] = pd.to_numeric(result[col], errors="coerce")

    result = result.dropna(
        subset=["zone", "cropcode", "unit", "factor"]
    )

    return result


def summarise(df, name):
    grouped = (
        df.groupby(["zone", "cropcode", "unit", "size"], dropna=False)
        .agg(
            factor_count=("factor", "nunique"),
            factor_min=("factor", "min"),
            factor_max=("factor", "max"),
            records=("factor", "size"),
        )
        .reset_index()
    )

    print(f"\n{name}:")
    print("Records with factors:", len(df))
    print("Distinct zone/crop/unit/size combinations:", len(grouped))
    print("Combinations with multiple factors:",
          int((grouped["factor_count"] > 1).sum()))

    return grouped


def compare(left, right, left_name, right_name):
    keys = ["zone", "cropcode", "unit", "size"]

    merged = left.merge(
        right,
        on=keys,
        how="inner",
        suffixes=("_left", "_right"),
    )

    if merged.empty:
        print(f"\nNO MATCHES: {left_name} vs {right_name}")
        return

    merged["same_factor"] = np.isclose(
        merged["factor_min_left"],
        merged["factor_min_right"],
        rtol=1e-5,
        atol=1e-5,
    ) & np.isclose(
        merged["factor_max_left"],
        merged["factor_max_right"],
        rtol=1e-5,
        atol=1e-5,
    )

    print("\n" + "=" * 85)
    print(f"COMPARISON: {left_name} vs {right_name}")
    print("=" * 85)
    print("Matching combinations:", len(merged))
    print("Same minimum and maximum factor:",
          int(merged["same_factor"].sum()))
    print("Different factor ranges:",
          int((~merged["same_factor"]).sum()))

    print("\nExamples with different factor ranges:")
    different = merged[~merged["same_factor"]]

    if different.empty:
        print("None")
    else:
        print(
            different[
                keys + [
                    "factor_min_left", "factor_max_left",
                    "factor_min_right", "factor_max_right",
                    "records_left", "records_right",
                ]
            ].head(20).to_string(index=False)
        )


def main():
    datasets = {
        name: load_dataset(name)
        for name in FILES
    }

    summaries = {
        name: summarise(df, name)
        for name, df in datasets.items()
    }

    compare(
        summaries["field"],
        summaries["disposition"],
        "Field harvest",
        "Crop disposition",
    )

    compare(
        summaries["tree"],
        summaries["disposition"],
        "Tree harvest",
        "Crop disposition",
    )

    compare(
        summaries["tree"],
        summaries["field"],
        "Tree harvest",
        "Field harvest",
    )


if __name__ == "__main__":
    main()
