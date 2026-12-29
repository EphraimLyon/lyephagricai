from pathlib import Path
import subprocess

DOC_DIR = Path("apps/ml/data/documentation/ghs_wave5")

TERMS = [
    "s11fq14",
    "approximately, what percent",
    "what percent of",
    "percent of [plot]",
    "planted with",
    "tree/permanent crop",
    "tree and permanent crops",
    "area occupied",
    "percentage of plot",
    "crop planted on plot",
]

pdfs = sorted(DOC_DIR.rglob("*.pdf"))

print("PDF documents found:", len(pdfs))

for pdf in pdfs:
    result = subprocess.run(
        ["pdftotext", "-layout", str(pdf), "-"],
        capture_output=True,
        text=True,
    )

    if result.returncode != 0:
        print("\nEXTRACTION FAILED:", pdf)
        continue

    pages = result.stdout.split("\f")
    document_matches = 0

    for page_number, page in enumerate(pages, start=1):
        lines = page.splitlines()
        matched = [
            i for i, line in enumerate(lines)
            if any(term.lower() in line.lower() for term in TERMS)
        ]

        if not matched:
            continue

        document_matches += 1

        print("\n" + "=" * 100)
        print(f"DOCUMENT: {pdf.name} | PAGE: {page_number}")
        print("=" * 100)

        printed = set()

        for index in matched:
            start = max(0, index - 10)
            end = min(len(lines), index + 16)

            for i in range(start, end):
                if i not in printed:
                    print(lines[i])
                    printed.add(i)

            print("...")

    if document_matches:
        print(
            f"\nMATCHING PAGES IN {pdf.name}: "
            f"{document_matches}"
        )

print("\nSEARCH COMPLETE")
