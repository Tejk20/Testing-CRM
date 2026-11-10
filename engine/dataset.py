"""Dataset: everything the dashboard reads, rebuilt from the files currently uploaded.

`standardize_file` is the expensive step (cache it per file hash). `merge_files` is
cheap and pure: removing a file from the list simply removes its rows, so widgets
fall back to placeholders on their own, and nothing accumulates between reruns.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

import pandas as pd

from engine.ingestion import ingest_bytes
from engine.standardization import SourceReport, StandardizedSource, standardize_sheet

UNDATED = "Undated"
TABLES = ("vertical", "service", "staff", "customer", "new_clients", "quality")
_SUPPLEMENTARY = 1_000_000          # rows from header-embedded comparison columns rank below real period rows


@dataclass
class FileResult:
    file_name: str
    file_hash: str
    sources: list = field(default_factory=list)
    error: Optional[str] = None


def standardize_file(file_name: str, content: bytes) -> FileResult:
    try:
        ing = ingest_bytes(file_name, content)
    except Exception as exc:                                  # unreadable / unsupported file
        return FileResult(file_name, "", [], error=f"{type(exc).__name__}: {exc}")
    sources = []
    for sheet in ing.sheet_names:
        try:
            sources.append(standardize_sheet(ing, sheet))
        except Exception as exc:                              # one bad sheet must not sink the file
            rep = SourceReport(file_name, sheet, status="ERROR")
            rep.warnings.append(f"Failed while standardizing: {type(exc).__name__}: {exc}")
            sources.append(StandardizedSource(rep))
    return FileResult(file_name, ing.file_hash, sources)


@dataclass
class Dataset:
    tables: dict
    sources: list                       # SourceReport, in upload order
    notices: list
    files: list

    @property
    def sheet_names(self) -> list:
        return [s.sheet for s in self.sources]

    @property
    def periods(self) -> list:
        ps = set()
        for t in self.tables.values():
            if "period" in t:
                ps |= set(t["period"].dropna())
        return sorted(ps)

    @property
    def has_undated(self) -> bool:
        return any(t["period"].isna().any() for t in self.tables.values() if "period" in t and len(t))

    @property
    def period_options(self) -> list:
        """Latest first, 'Undated' last. The first item is the sensible default."""
        return list(reversed(self.periods)) + ([UNDATED] if self.has_undated else [])

    def mapping_report(self) -> pd.DataFrame:
        rows = []
        for s in self.sources:
            for m in s.mappings:
                rows.append({"File": s.file, "Sheet": s.sheet, "Report type": s.report_type,
                             "Source column": m.raw, "Mapped to": m.field, "Method": m.method,
                             "Confidence": m.confidence,
                             "Period tag": m.tag.raw if m.tag else "", "Note": ""})
            for raw, why in s.unmapped:
                rows.append({"File": s.file, "Sheet": s.sheet, "Report type": s.report_type,
                             "Source column": raw, "Mapped to": "—", "Method": "unmapped",
                             "Confidence": None, "Period tag": "", "Note": why})
            for raw in s.deferred:
                rows.append({"File": s.file, "Sheet": s.sheet, "Report type": s.report_type,
                             "Source column": raw, "Mapped to": "—", "Method": "deferred",
                             "Confidence": None, "Period tag": "", "Note": "YTD / fiscal period (not supported yet)"})
        return pd.DataFrame(rows)

    def file_status(self) -> pd.DataFrame:
        rows = []
        for fr in self.files:
            if fr.error:
                rows.append({"File": fr.file_name, "Sheets loaded": 0, "Rows loaded": 0, "Periods": "—",
                             "Status": "ERROR", "Notes": fr.error})
                continue
            loaded = [s for s in (x.report for x in fr.sources) if s.status == "LOADED"]
            pset = sorted({p for x in fr.sources if x.table is not None for p in x.table["period"].dropna()})
            review = any(s.status in ("BLOCKED", "ERROR") or s.period_state in ("CONFLICT", "UNPARSED")
                         for s in (x.report for x in fr.sources))
            ignored = [s.sheet for s in (x.report for x in fr.sources) if s.status == "SKIPPED"]
            notes = [f"Ignored sheet(s): {', '.join(ignored)}"] if ignored else []
            rows.append({"File": fr.file_name, "Sheets loaded": len(loaded),
                         "Rows loaded": sum(s.rows_out for s in loaded),
                         "Periods": f"{pset[0]} → {pset[-1]} ({len(pset)})" if pset else "—",
                         "Status": "REVIEW" if review or not loaded else "OK", "Notes": "; ".join(notes)})
        return pd.DataFrame(rows)


def merge_files(results: list) -> Dataset:
    """Combine files in upload order. For each (report type, period) the newer upload
    wins and a notice says what was replaced. Header-embedded comparison columns
    (e.g. 'September 2026 Profit' in an October file) never override real period rows."""
    notices, sources, pieces, order = [], [], {}, 0
    for fr in results:
        if fr.error:
            notices.append(f"{fr.file_name}: could not be read ({fr.error}).")
        for src in fr.sources:
            sources.append(src.report)
            order += 1
            rep = src.report
            for w in rep.warnings:
                notices.append(f"{rep.file} › {rep.sheet}: {w}")
            if src.table is not None and len(src.table):
                t = src.table.copy()
                t["_prio"] = order + (t["period_source"] != "header").astype(int) * _SUPPLEMENTARY
                pieces.setdefault(rep.report_type, []).append(t)

    tables = {}
    for rtype in TABLES:
        if rtype not in pieces:
            tables[rtype] = pd.DataFrame(columns=["period"])
            continue
        df = pd.concat(pieces[rtype], ignore_index=True)
        bucket = df["period"].fillna("__undated__")
        top = df.groupby(bucket)["_prio"].transform("max")
        losers = df[df["_prio"] != top]
        for b, g in losers.groupby(bucket[losers.index]):
            win = df[(bucket == b) & (df["_prio"] == top[bucket == b].iloc[0])].iloc[0]
            for _, lg in g.groupby(["_source_file", "_source_sheet", "_prio"]):
                lo = lg.iloc[0]
                why = ("it is a comparison column, not the period's own data" if lo["_prio"] < _SUPPLEMENTARY <= win["_prio"]
                       else "newer upload wins")
                label = "undated rows" if b == "__undated__" else b
                notices.append(f"{rtype} {label}: using {win['_source_file']} › {win['_source_sheet']}; "
                               f"ignored {lo['_source_file']} › {lo['_source_sheet']} ({why}).")
        df = df[df["_prio"] == top].drop(columns="_prio")
        sort_cols = ["period"] + [c for c in ("vertical", "employee", "service_category") if c in df]
        tables[rtype] = df.sort_values(sort_cols, na_position="last").reset_index(drop=True)
    return Dataset(tables, sources, notices, results)


def build_dataset(files: list) -> Dataset:
    """Convenience: files = [(name, bytes), ...] in upload order."""
    return merge_files([standardize_file(n, c) for n, c in files])


# ---------------------------------------------------------------- dashboard adapter
_INTERNAL = {"period_source", "dq_flags", "profit_margin_reported", "profit_margin_calc", "profit_margin_source"}
_RENAME = {
    "vertical": "Vertical", "employee": "Employee", "service_category": "Service Category",
    "transactions": "Transactions", "sales": "Sales", "profit": "Profit", "profit_margin": "Profit Margin",
    "reconciliation_status": "Reconciliation Status", "exception_id": "Exception ID", "rule_name": "Rule Name",
    "severity": "Severity", "status": "Status", "flagged_row": "Flagged Row", "customer_id": "Customer ID",
    "category": "Category", "client_type": "Client Type", "acquisition_date": "Acquisition Date",
}


def _for_period(df: pd.DataFrame, period: Optional[str]) -> pd.DataFrame:
    if df.empty or period is None or "period" not in df:
        return df
    return df[df["period"].isna()] if period == UNDATED else df[df["period"] == period]


def _display(df: pd.DataFrame, keep: Optional[list] = None) -> pd.DataFrame:
    if df.empty:                       # keep the expected columns so page code can index them safely
        return pd.DataFrame(columns=[_RENAME.get(c, c) for c in keep] if keep else [])
    cols = keep if keep else [c for c in df.columns if not c.startswith("_") and c not in _INTERNAL and c != "period"]
    return df[[c for c in cols if c in df]].rename(columns=_RENAME).reset_index(drop=True)


def dashboard_frames(ds: Dataset, period: Optional[str]) -> dict:
    """Frames shaped like the ones app.py already consumes (same column names)."""
    t = ds.tables
    return {
        "verticals": _display(_for_period(t["vertical"], period),
                              ["vertical", "transactions", "sales", "profit", "profit_margin"]),
        "services": _display(_for_period(t["service"], period),
                             ["vertical", "service_category", "transactions", "sales", "profit", "profit_margin"]),
        "staff": _display(_for_period(t["staff"], period),
                          ["employee", "vertical", "transactions", "sales", "profit", "profit_margin",
                           "reconciliation_status"]),
        "issues": _display(_for_period(t["quality"], period)),
        "customer_raw": _display(t["customer"]),
        "new_clients_raw": _display(t["new_clients"]),
    }
