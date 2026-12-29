from pathlib import Path
import re
import pyreadstat

BASE = Path("apps/ml/data/raw/external/ghs_wave5_stata_v03")

PATTERN = re.compile(
    r"conversion|convert|kg/l|kilogram|kilograms|"
    r"litre|liter|quantity|harvest|sa3iiiq23_conv",
    re.IGNORECASE,
)

TARGETS = {
    "sa3iiiq23_conv",
    "sa3iq9_conv",
}

files = sorted(BASE.glob("*.dta"))

print("=" * 90)
print("WAVE 5 STATA EMBEDDED METADATA AUDIT")
print("Files found:", len(files))
print("=" * 90)

matches = 0

for path in files:
    try:
        _, meta = pyreadstat.read_dta(
            str(path),
            metadataonly=True,
        )

        variable_labels = meta.column_names_to_labels or {}
        relevant = []

        for variable in meta.column_names:
            label = variable_labels.get(variable, "")
            if PATTERN.search(variable) or PATTERN.search(str(label)):
                relevant.append((variable, label))

        if relevant:
            matches += 1
            print(f"\nFILE: {path.name}")
            print("Dataset label:", meta.file_label or "(none)")

            for variable, label in relevant:
                print(f"  Variable: {variable}")
                print(f"  Label:    {label or '(none)'}")

                if variable in TARGETS:
                    value_labels = (
                        meta.variable_value_labels or {}
                    ).get(variable, {})
                    print("  Value labels:", value_labels or "(none)")

    except Exception as exc:
        print(f"\nERROR reading {path.name}: {exc}")

print("\n" + "=" * 90)
print("Files containing relevant metadata:", matches)
print("=" * 90)
