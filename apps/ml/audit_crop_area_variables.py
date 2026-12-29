from pathlib import Path
import pyreadstat
import pandas as pd

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

FILES = [
    "sect11f_plantingw5.dta",
    "sect11a1_plantingw5.dta",
    "secta3i_harvestw5.dta",
]

KEYWORDS = [
    "area", "plot", "land", "size", "hectare", "square",
    "crop", "plant", "measure", "cultivat", "portion",
    "field", "intercrop", "share", "fraction", "percent",
]

for filename in FILES:
    path = BASE / filename
    df, meta = pyreadstat.read_dta(path)

    labels = meta.column_names_to_labels or {}

    print("\n" + "=" * 100)
    print(f"FILE: {filename}")
    print("=" * 100)
    print("Rows:", len(df))
    print("Columns:", len(df.columns))

    candidates = []

    for col in df.columns:
        label = str(labels.get(col, ""))
        searchable = f"{col} {label}".lower()

        if any(keyword in searchable for keyword in KEYWORDS):
            candidates.append(col)

    print("\nCANDIDATE VARIABLES:", len(candidates))

    for col in candidates:
        series = df[col]
        non_null = series.notna().sum()
        unique = series.nunique(dropna=True)

        print("\n" + "-" * 90)
        print(f"Variable: {col}")
        print(f"Questionnaire label: {labels.get(col, '(no label)')}")
        print(f"Non-null: {non_null}/{len(df)}")
        print(f"Unique values: {unique}")

        if unique <= 20:
            print("Value counts:")
            print(series.value_counts(dropna=False).to_string())
        else:
            print("Examples:")
            print(series.dropna().head(10).to_list())

    print("\nEND OF FILE:", filename)

print("\nAUDIT COMPLETE")
