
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

SUPPORTED_EXTENSIONS = {".xlsx"}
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
    original_bytes: bytes

    @property
    def file_size_mb(self) -> float:
        return self.file_size_bytes / (1024 * 1024)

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


def score_header_row(row: pd.Series) -> int:
    """
    Estimate whether a row contains column headings.

    This does NOT automatically certify the detected row.
    """

    values = [
        clean_cell(value).lower()
        for value in row.tolist()
    ]

    non_empty = [value for value in values if value]

    if not non_empty:
        return 0

    keyword_matches = sum(
        1 for value in non_empty
        if value in HEADER_KEYWORDS
        or any(keyword in value for keyword in HEADER_KEYWORDS)
    )

    uniqueness = len(set(non_empty)) / len(non_empty)

    score = keyword_matches * 2

    if uniqueness >= 0.8:
        score += 2

    if len(non_empty) >= 3:
        score += 1

    return score


def detect_header(df: pd.DataFrame) -> tuple[
    int | None,
    str,
    list[str],
]:
    """
    Search the first 30 rows for a likely header.

    Returns:
        row index, confidence level, detected header labels.
    """

    if df.empty:
        return None, "NONE", []

    best_row = None
    best_score = 0

    for row_index in range(min(30, len(df))):
        score = score_header_row(df.iloc[row_index])

        if score > best_score:
            best_score = score
            best_row = row_index

    if best_row is None:
        return None, "NONE", []

    detected_headers = [
        clean_cell(value)
        for value in df.iloc[best_row].tolist()
    ]

    detected_headers = [
        value if value else f"Unnamed_{index}"
        for index, value in enumerate(detected_headers)
    ]

    if best_score >= 8:
        confidence = "HIGH"
    elif best_score >= 4:
        confidence = "MEDIUM"
    else:
        confidence = "LOW"

    return best_row, confidence, detected_headers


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
    report_type: str,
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
        raise ValueError(
            "File object must provide a getvalue() method."
        )

    validate_file(filename, file_bytes, max_file_mb)

    file_hash = calculate_file_hash(file_bytes)

    try:
        excel_file = pd.ExcelFile(
            io.BytesIO(file_bytes),
            engine="openpyxl",
        )

        sheet_names = excel_file.sheet_names

        if not sheet_names:
            raise ValueError("Workbook contains no worksheets.")

        sheets = {}

        for sheet_name in sheet_names:
            sheets[sheet_name] = pd.read_excel(
                excel_file,
                sheet_name=sheet_name,
                header=None,
                dtype=object,
            )

    except Exception as exc:
        raise ValueError(
            f"Unable to read '{filename}'. "
            f"Check whether the workbook is valid and not corrupted. "
            f"Technical detail: {exc}"
        ) from exc

    inspections = [
        inspect_sheet(sheet_name, dataframe)
        for sheet_name, dataframe in sheets.items()
    ]

    detected_period = detect_reporting_period(
        filename,
        reporting_period,
    )

    return IngestedWorkbook(
        filename=filename,
        report_type=report_type,
        file_hash=file_hash,
        file_size_bytes=len(file_bytes),
        reporting_period=detected_period,
        sheet_names=sheet_names,
        sheets=sheets,
        inspections=inspections,
        original_bytes=file_bytes,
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
