
"""
SunRaj Intelligence
Module: engine/ingestion.py

Purpose:
- Safely receive Excel workbooks.
- Inspect workbook sheets and dimensions.
- Detect likely header rows without assuming a fixed layout.
- Identify reporting periods where possible.
- Generate file fingerprints for duplicate detection.
- Preserve original data for downstream validation.

IMPORTANT:
This module does not calculate financial metrics or merge reports.
"""

from __future__ import annotations

import csv
import hashlib
import io
import re

from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pandas as pd


# ---------------------------------------------------------
# CONFIGURATION
# ---------------------------------------------------------

SUPPORTED_EXTENSIONS = {".xlsx", ".xlsm", ".csv"}
DEFAULT_MAX_FILE_MB = 30

HEADER_KEYWORDS = {
    "particulars",
    "vertical",
    "employee",
    "staff",
    "team",
    "target",
    "achieved",
    "profit",
    "sales",
    "net sales",
    "transaction",
    "count",
    "customer",
    "client",
    "lead source",
    "total enquiry",
    "conversion lead",
    "reporting period",
    "service category",
    "revenue",
    "date",
}

DATE_PATTERNS = [
    r"\d{2}\.\d{2}\.\d{2,4}",
    r"\d{2}[-/]\d{2}[-/]\d{2,4}",
    r"\d{4}[-/]\d{2}[-/]\d{2}",
]


# ---------------------------------------------------------
# DATA STRUCTURES
# ---------------------------------------------------------

@dataclass
class SheetInspection:
    name: str
    rows: int
    columns: int
    non_empty_cells: int
    likely_header_row: int | None
    header_confidence: str
    detected_headers: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def header_found(self) -> bool:
        return self.likely_header_row is not None


@dataclass
class IngestedWorkbook:
    filename: str
    report_type: str
    file_hash: str
    file_size_bytes: int
    reporting_period: str | None
    sheet_names: list[str]
    sheets: dict[str, pd.DataFrame]
    inspections: list[SheetInspection]

    @property
    def file_size_mb(self) -> float:
        return self.file_size_bytes / (1024 * 1024)

    @property
    def file_name(self) -> str:
        return self.filename

    def extract_table(self, sheet_name: str, header_row: int | None = None) -> pd.DataFrame:
        """Slice a raw sheet at its header row. Adds lineage; values are not coerced."""
        raw = self.get_sheet(sheet_name)
        h = self.get_inspection(sheet_name).likely_header_row if header_row is None else header_row
        if h is None:
            raise ValueError(f"No header row detected in '{sheet_name}'.")
        headers, seen = [], {}
        for i, cell in enumerate(raw.iloc[h].tolist()):
            name = re.sub(r"\s+", " ", clean_cell(cell)) or f"unnamed_{i}"
            seen[name] = seen.get(name, 0) + 1
            headers.append(name if seen[name] == 1 else f"{name}_{seen[name]}")
        body = raw.iloc[h + 1:].copy()
        body.columns = headers
        body = body.dropna(how="all")
        source_rows = (body.index + 1).tolist()          # matches the Excel row number
        body.insert(0, "_source_file", self.filename)
        body.insert(1, "_source_sheet", sheet_name)
        body.insert(2, "_source_row", source_rows)
        return body.reset_index(drop=True)

    def get_sheet(self, sheet_name: str) -> pd.DataFrame:
        """Return a copy of a raw sheet."""
        if sheet_name not in self.sheets:
            raise KeyError(
                f"Sheet '{sheet_name}' not found in {self.filename}."
            )

        return self.sheets[sheet_name].copy()

    def get_inspection(self, sheet_name: str) -> SheetInspection:
        for inspection in self.inspections:
            if inspection.name == sheet_name:
                return inspection

        raise KeyError(f"No inspection available for '{sheet_name}'.")


# ---------------------------------------------------------
# BASIC VALIDATION
# ---------------------------------------------------------

def validate_file(
    filename: str,
    file_bytes: bytes,
    max_file_mb: int = DEFAULT_MAX_FILE_MB,
) -> None:
    """Validate file extension, size and empty uploads."""

    if not filename:
        raise ValueError("Uploaded file has no filename.")

    extension = Path(filename).suffix.lower()

    if extension not in SUPPORTED_EXTENSIONS:
        raise ValueError(
            f"Unsupported file type: {extension}. "
            "Please upload an .xlsx workbook."
        )

    if not file_bytes:
        raise ValueError("The uploaded workbook is empty.")

    max_bytes = max_file_mb * 1024 * 1024

    if len(file_bytes) > max_bytes:
        raise ValueError(
            f"File exceeds the {max_file_mb} MB upload limit."
        )


def calculate_file_hash(file_bytes: bytes) -> str:
    """Generate a SHA-256 fingerprint of the original file."""

    return hashlib.sha256(file_bytes).hexdigest()


# ---------------------------------------------------------
# REPORTING PERIOD DETECTION
# ---------------------------------------------------------

def detect_reporting_period(
    filename: str,
    reporting_period: str | None = None,
) -> str | None:
    """
    Use an explicitly supplied period first.
    Otherwise, look for date patterns in the filename.

    This is only a suggestion, not a confirmed accounting period.
    """

    if reporting_period and reporting_period.strip():
        return reporting_period.strip()

    for pattern in DATE_PATTERNS:
        match = re.search(pattern, filename)

        if match:
            return match.group(0)

    return None


# ---------------------------------------------------------
# HEADER DETECTION
# ---------------------------------------------------------

def clean_cell(value: Any) -> str:
    """Convert a cell value into a clean text representation."""

    if pd.isna(value):
        return ""

    return str(value).strip()


_NUMERIC_TEXT = re.compile(r"^\(?-?\s*[₹$€]?\s*[\d,]+(\.\d+)?\s*%?\)?$")


def is_numeric_cell(value: Any) -> bool:
    """Numbers and number-like text: 1200, '₹1,20,000', '(300)', '12%'."""
    if isinstance(value, bool):
        return False
    if isinstance(value, (int, float)):
        return not pd.isna(value)
    return bool(_NUMERIC_TEXT.match(clean_cell(value)))


def keyword_hits(texts: list[str]) -> int:
    """Whole-word matches only, so 'count' does not match 'account'."""
    hits = 0
    for text in texts:
        t = re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()
        if any(re.search(rf"\b{re.escape(k)}\b", t) for k in HEADER_KEYWORDS):
            hits += 1
    return hits


def score_header_row(df: pd.DataFrame, row_index: int) -> tuple[float, str]:
    """Structure first (mostly text, unique labels, numeric data beneath); keywords are a small bonus."""
    row = df.iloc[row_index].tolist()
    cells = [c for c in row if clean_cell(c)]
    texts = [clean_cell(c) for c in cells if isinstance(c, str) and not is_numeric_cell(c)]
    if len(texts) < 2:
        return 0.0, "NONE"
    below = [c for c in df.iloc[row_index + 1: row_index + 6].to_numpy().ravel() if clean_cell(c)]
    if not below:
        return 0.0, "NONE"
    numeric_share = sum(is_numeric_cell(c) for c in below) / len(below)
    fill = len(texts) / len(cells)
    uniqueness = len({t.lower() for t in texts}) / len(texts)
    score = len(texts) * fill * uniqueness * (1 + numeric_share) + 0.25 * keyword_hits(texts)
    if fill >= 0.9 and uniqueness >= 0.9 and numeric_share >= 0.3:
        confidence = "HIGH"
    elif len(texts) >= 3:
        confidence = "MEDIUM"
    else:
        confidence = "LOW"
    return round(score, 2), confidence


def detect_header(df: pd.DataFrame) -> tuple[int | None, str, list[str]]:
    """Search the first 30 rows. Returns (row index, confidence, header labels)."""
    if df.empty:
        return None, "NONE", []
    best_row, best_score, best_conf = None, 0.0, "NONE"
    for i in range(min(30, len(df))):
        score, conf = score_header_row(df, i)
        if score > best_score:
            best_row, best_score, best_conf = i, score, conf
    if best_row is None:
        return None, "NONE", []
    headers = [clean_cell(v) or f"Unnamed_{i}" for i, v in enumerate(df.iloc[best_row].tolist())]
    return best_row, best_conf, headers


# ---------------------------------------------------------
# SHEET INSPECTION
# ---------------------------------------------------------

def inspect_sheet(
    sheet_name: str,
    df: pd.DataFrame,
) -> SheetInspection:

    header_row, confidence, headers = detect_header(df)

    warnings = []

    if df.empty:
        warnings.append("Sheet is empty.")

    if header_row is None:
        warnings.append("No likely header row detected.")

    if confidence == "LOW":
        warnings.append(
            "Header detection confidence is low. Manual review required."
        )

    if df.isna().all().any():
        warnings.append("One or more completely empty columns detected.")

    if df.duplicated().any():
        warnings.append(
            "Identical rows detected. Investigate before removing duplicates."
        )

    return SheetInspection(
        name=sheet_name,
        rows=len(df),
        columns=df.shape[1],
        non_empty_cells=int(df.notna().sum().sum()),
        likely_header_row=header_row,
        header_confidence=confidence,
        detected_headers=headers,
        warnings=warnings,
    )


# ---------------------------------------------------------
# WORKBOOK INGESTION
# ---------------------------------------------------------

def ingest_workbook(
    uploaded_file: Any,
    report_type: str | None = None,
    reporting_period: str | None = None,
    max_file_mb: int = DEFAULT_MAX_FILE_MB,
) -> IngestedWorkbook:
    """
    Receive and inspect a Streamlit UploadedFile or
    another file-like object exposing getvalue().

    Original sheets are retained as header=None DataFrames.
    No source rows are silently deleted or combined.
    """

    if uploaded_file is None:
        raise ValueError("No file was provided.")
    filename = getattr(uploaded_file, "name", "uploaded.xlsx")
    try:
        file_bytes = uploaded_file.getvalue()
    except AttributeError:
        raise ValueError("File object must provide a getvalue() method.")
    return ingest_bytes(filename, file_bytes, report_type, reporting_period, max_file_mb)


def read_csv_sheet(file_bytes: bytes, sheet_name: str) -> dict[str, pd.DataFrame]:
    """One CSV = one sheet, read raw (no header assumed) so header detection works as for Excel."""
    text = None
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):      # latin-1 never fails, so text is always set
        try:
            text = file_bytes.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    try:
        dialect = csv.Sniffer().sniff(text[:8192], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows = list(csv.reader(io.StringIO(text), dialect))
    width = max((len(r) for r in rows), default=0)
    rows = [[(c.strip() or None) for c in r] + [None] * (width - len(r)) for r in rows]
    return {sheet_name: pd.DataFrame(rows, dtype=object)}


def ingest_bytes(
    filename: str,
    file_bytes: bytes,
    report_type: str | None = None,
    reporting_period: str | None = None,
    max_file_mb: int = DEFAULT_MAX_FILE_MB,
) -> IngestedWorkbook:
    validate_file(filename, file_bytes, max_file_mb)

    file_hash = calculate_file_hash(file_bytes)

    try:
        if Path(filename).suffix.lower() == ".csv":
            sheets = read_csv_sheet(file_bytes, Path(filename).stem)
            sheet_names = list(sheets)
        else:
            with pd.ExcelFile(io.BytesIO(file_bytes), engine="openpyxl") as excel_file:
                sheet_names = excel_file.sheet_names

                if not sheet_names:
                    raise ValueError("Workbook contains no worksheets.")

                sheets = {
                    name: pd.read_excel(excel_file, sheet_name=name, header=None, dtype=object)
                    for name in sheet_names
                }
    except Exception as exc:
        raise ValueError(
            f"Unable to read '{filename}'. "
            f"Check whether the file is valid and not corrupted. "
            f"Technical detail: {exc}"
        ) from exc

    inspections = [inspect_sheet(name, df) for name, df in sheets.items()]

    return IngestedWorkbook(
        filename=filename,
        report_type=report_type,
        file_hash=file_hash,
        file_size_bytes=len(file_bytes),
        reporting_period=detect_reporting_period(filename, reporting_period),
        sheet_names=sheet_names,
        sheets=sheets,
        inspections=inspections,
    )


# ---------------------------------------------------------
# MULTI-FILE INGESTION
# ---------------------------------------------------------

def ingest_multiple_workbooks(
    uploads: dict[str, Any],
    reporting_period: str | None = None,
) -> dict[str, IngestedWorkbook]:
    """
    Ingest multiple reports independently.

    Example:
        {
            "Sales": sales_uploaded_file,
            "Staff": staff_uploaded_file,
            "Targets": target_uploaded_file
        }

    Returns:
        Dictionary containing successfully ingested workbooks.

    Raises an error if the same file has been assigned to
    multiple report categories.
    """

    results = {}
    hashes_seen = {}

    for report_type, uploaded_file in uploads.items():

        if uploaded_file is None:
            continue

        workbook = ingest_workbook(
            uploaded_file=uploaded_file,
            report_type=report_type,
            reporting_period=reporting_period,
        )

        if workbook.file_hash in hashes_seen:
            previous_type = hashes_seen[workbook.file_hash]

            raise ValueError(
                f"Duplicate upload detected: '{workbook.filename}' "
                f"was already assigned to '{previous_type}'."
            )

        hashes_seen[workbook.file_hash] = report_type

        results[report_type] = workbook

    return results


# ---------------------------------------------------------
# REPORTING / DEBUG SUMMARY
# ---------------------------------------------------------

def get_ingestion_summary(
    workbooks: dict[str, IngestedWorkbook],
) -> pd.DataFrame:

    rows = []

    for report_type, workbook in workbooks.items():

        rows.append({
            "Report Type": report_type,
            "Filename": workbook.filename,
            "Reporting Period": workbook.reporting_period or "Unconfirmed",
            "Sheets": len(workbook.sheet_names),
            "File Size (MB)": round(workbook.file_size_mb, 2),
            "SHA-256": workbook.file_hash[:12],
            "Status": "INGESTED",
        })

    return pd.DataFrame(rows)


def get_sheet_inventory(
    workbook: IngestedWorkbook,
) -> pd.DataFrame:

    return pd.DataFrame([
        {
            "Sheet": item.name,
            "Rows": item.rows,
            "Columns": item.columns,
            "Non-empty Cells": item.non_empty_cells,
            "Header Row (0-based)": (
                item.likely_header_row
                if item.likely_header_row is not None
                else "Not detected"
            ),
            "Header Confidence": item.header_confidence,
            "Warnings": "; ".join(item.warnings) or "None",
        }
        for item in workbook.inspections
    ])

IngestionResult = IngestedWorkbook        # name my engine/standardization.py imports
def _is_blank(value: Any) -> bool:
    return value is None or (isinstance(value, str) and not value.strip()) or bool(pd.isna(value))