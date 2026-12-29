from pathlib import Path
import subprocess
import sys

DOC_DIR = Path("apps/ml/data/documentation/ghs_wave5")

PDFS = [
    "post_harvest_agriculture_questionnaire.pdf",
    "post_harvest_interviewer_manual.pdf",
    "post_harvest_measurer_manual.pdf",
]

SEARCH_TERMS = [
    "s11fq14",
    "approximately, what percent",
    "what percent of",
    "tree/permanent crop",
    "permanent crop",
    "percentage of the plot",
    "intercropping",
    "area planted",
]

for filename in PDFS:
    path = DOC_DIR / filename

    print("\n" + "=" * 100)
    print("DOCUMENT:", filename)
    print("=" * 100)

    if not path.exists():
        print("NOT FOUND:", path)
        continue

    result = subprocess.run(
        ["pdftotext", "-layout", str(path), "-"],
        capture_output=True,
        text=True,
    )

    if result.returncode != 0:
        print("PDF extraction failed:", result.stderr)
        continue

    pages = result.stdout.split("\f")
    matches = 0

    for page_number, page in enumerate(pages, start=1):
        lines = page.splitlines()

        matching_lines = [
            i for i, line in enumerate(lines)
            if any(term.lower() in line.lower() for term in SEARCH_TERMS)
        ]

        if not matching_lines:
            continue

        matches += 1
        print(f"\n--- PAGE {page_number} ---")

        printed = set()

        for index in matching_lines:
            start = max(0, index - 5)
            end = min(len(lines), index + 7)

            for line_index in range(start, end):
                if line_index not in printed:
                    print(lines[line_index])
                    printed.add(line_index)

            print("...")

    if matches == 0:
        print("No matching terms found.")

    print(f"\nPages containing matches: {matches}")

print("\nDOCUMENTATION AUDIT COMPLETE")
