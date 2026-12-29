from pathlib import Path
import subprocess

DOCS = Path("apps/ml/data/documentation/ghs_wave5")

KEYWORDS = [
    "conversion factor",
    "kg/l conversion",
    "kg/litre",
    "kilogram",
    "litre",
    "local unit",
    "standard unit",
    "quantity conversion",
    "weight conversion",
]

PDFS = sorted(DOCS.glob("*.pdf"))

if not PDFS:
    raise SystemExit(f"No PDF files found in {DOCS}")

for pdf in PDFS:
    result = subprocess.run(
        ["pdftotext", "-layout", str(pdf), "-"],
        capture_output=True,
        text=True,
        check=True
    )

    lines = result.stdout.splitlines()
    matches = []

    for i, line in enumerate(lines):
        lower = line.lower()

        if any(keyword in lower for keyword in KEYWORDS):
            start = max(0, i - 3)
            end = min(len(lines), i + 5)

            matches.append((i + 1, lines[start:end]))

    if matches:
        print("\n" + "=" * 90)
        print(f"DOCUMENT: {pdf.name}")
        print("=" * 90)

        for line_number, context in matches:
            print(f"\n--- Match near line {line_number} ---")
            print("\n".join(context))

print("\nDOCUMENTATION AUDIT COMPLETE")
