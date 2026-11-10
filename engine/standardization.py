"""Standardization: raw sheet -> canonical, cleaned, period-keyed table.

Cleaning is part of this step, not a separate pass: blank rows, total rows and exact
duplicates are removed, text is trimmed, numbers are parsed with one parser, vertical
names are mapped to the master list, merged-cell labels are filled down, and blanks
stay NULL (never zero). Everything done is recorded on the SourceReport, so the
output is explainable. Nothing is imputed except profit margin, which is derived
from profit and sales and tagged as such.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

import numpy as np
import pandas as pd
from rapidfuzz import fuzz, process

from engine import periods as P
from engine.ingestion import IngestionResult, _is_blank
from engine.schema import SCHEMAS, KNOWN_VERTICALS, ReportSchema, canonical_vertical, norm, sheet_key

FUZZY_CUTOFF = 88
LINEAGE = ["_source_file", "_source_sheet", "_source_row"]
_YTD = re.compile(r"(?<![a-z])(f?ytd|year\s*to\s*date)(?![a-z])", re.I)
_TOTAL = re.compile(r"^(?:grand\s+|sub\s*-?\s*)?total\b|\btotal$", re.I)
_UNIT = re.compile(r"(?<![a-z])(lakhs?|lacs?|crores?|thousands?|millions?)(?![a-z])|'000", re.I)
_NULL_TOKENS = {"", "-", "--", "—", "–", "na", "n/a", "nan", "none", "null", "nil"}


# ------------------------------------------------------------------ parsing
def to_number(v: Any) -> float:
    """One numeric parser for the whole app. Blank / unreadable -> NaN, never 0.
    Handles ₹, Rs, commas (incl. lakh grouping), percent signs and (1,234) negatives."""
    if v is None or isinstance(v, bool):
        return np.nan
    if isinstance(v, (int, float, np.number)):
        return float(v)
    if not isinstance(v, str):
        return np.nan
    s = v.strip()
    if s.casefold() in _NULL_TOKENS:
        return np.nan
    neg = s.startswith("(") and s.endswith(")")
    if neg:
        s = s[1:-1]
    s = re.sub(r"(?i)rs\.?|inr|[₹$€,%\s]", "", s).replace("−", "-")
    try:
        x = float(s)
    except ValueError:
        return np.nan
    return -x if neg else x


def _clean_text(v: Any):
    if _is_blank(v):
        return None
    return re.sub(r"\s+", " ", str(v).strip())


# ------------------------------------------------------------------ reports
@dataclass
class ColMap:
    raw: str
    field: str
    method: str                      # exact | alias | fuzzy
    confidence: float
    tag: Optional[P.PeriodHit] = None

    @property
    def tag_key(self):
        return None if self.tag is None else (self.tag.kind, self.tag.month, self.tag.key)


@dataclass
class SourceReport:
    file: str
    sheet: str
    report_type: Optional[str] = None
    classified_by: str = ""
    header_row: Optional[int] = None
    status: str = "SKIPPED"          # LOADED | BLOCKED | SKIPPED | ERROR
    period_state: str = "ABSENT"
    period_key: Optional[str] = None
    period_detail: str = ""
    mappings: list = field(default_factory=list)
    unmapped: list = field(default_factory=list)     # (raw header, reason)
    deferred: list = field(default_factory=list)     # headers recognised but not supported yet
    actions: list = field(default_factory=list)      # cleaning actions taken
    warnings: list = field(default_factory=list)
    rows_in: int = 0
    rows_out: int = 0


@dataclass
class StandardizedSource:
    report: SourceReport
    table: Optional[pd.DataFrame] = None


# ------------------------------------------------------------ header mapping
def map_headers(headers: list[str], schema: ReportSchema):
    """exact -> alias -> fuzzy (rapidfuzz). Period words inside a header ('July Sales',
    'March 2026 Profit') are split off as a tag. Returns (colmaps, unmapped, deferred)."""
    index, choices = schema.alias_index, list(schema.alias_index)
    found, unmapped, deferred = [], [], []
    for raw in headers:
        if raw.startswith("unnamed_"):
            continue
        hit = P.find_period(raw)
        if _YTD.search(raw) or (hit and hit.kind == "unsupported"):
            deferred.append(raw)                     # TODO(data): YTD / fiscal period columns
            continue
        tag = hit if hit and hit.kind in ("full", "month_only") else None
        stem_src = raw if tag is None else raw[:tag.span[0]] + " " + raw[tag.span[1]:]
        stem = norm(stem_src)
        if not stem:
            unmapped.append((raw, "period-only header; wide month-column layouts not supported yet"))
            continue
        if stem in index:
            fld = index[stem]
            method = "exact" if stem == norm(fld.replace("_", " ")) else "alias"
            conf = 1.0
        else:
            best = process.extractOne(stem, choices, scorer=fuzz.ratio, score_cutoff=FUZZY_CUTOFF)
            if not best:
                unmapped.append((raw, "no matching field"))
                continue
            fld, method, conf = index[best[0]], "fuzzy", round(best[1] / 100, 2)
        if schema.field(fld).dtype not in ("number", "percent"):
            tag = None                               # period words only matter on metrics
        found.append(ColMap(raw, fld, method, conf, tag))
    chosen: dict = {}
    for cm in found:
        k = (cm.field, cm.tag_key)
        if k not in chosen:
            chosen[k] = cm
        elif cm.confidence > chosen[k].confidence:
            unmapped.append((chosen[k].raw, f"duplicate of '{cm.raw}'"))
            chosen[k] = cm
        else:
            unmapped.append((cm.raw, f"duplicate of '{chosen[k].raw}'"))
    return list(chosen.values()), unmapped, deferred


def classify(sheet_name: str, headers: list[str]):
    key = sheet_key(sheet_name)
    for s in SCHEMAS.values():
        if key in s.sheet_keys:
            return s, "sheet name"
    best = None
    for s in SCHEMAS.values():
        if s.name_only:
            continue
        fields = {c.field for c in map_headers(headers, s)[0]}
        if all(f.name in fields for f in s.required):
            score = (len(fields), len(s.required))
            if best is None or score > best[0]:
                best = (score, s)
    return (best[1], "headers") if best else (None, "unrecognised")


# --------------------------------------------------------------- one sheet
def standardize_sheet(ing: IngestionResult, sheet_name: str) -> StandardizedSource:
    raw = ing.get_sheet(sheet_name)
    insp = ing.get_inspection(sheet_name)
    rep = SourceReport(ing.file_name, sheet_name, header_row=insp.likely_header_row, rows_in=len(raw))
    if not insp.header_found:
        rep.warnings.append("No header row detected; sheet skipped.")
        return StandardizedSource(rep)
    table = ing.extract_table(sheet_name)
    headers = list(table.columns[3:])
    schema, rep.classified_by = classify(sheet_name, headers)
    if schema is None:
        rep.warnings.append("Sheet not recognised as any report type; ignored.")
        return StandardizedSource(rep)
    rep.report_type = schema.name

    cms, rep.unmapped, rep.deferred = map_headers(headers, schema)
    rep.mappings = cms
    for h in rep.deferred:
        rep.warnings.append(f"Column '{h}' is a YTD/fiscal period; not loaded yet. TODO(data)")
    missing = [f.name for f in schema.required if f.name not in {c.field for c in cms}]
    if missing and not schema.passthrough:
        rep.status = "BLOCKED"
        rep.warnings.append(f"Required field(s) not found: {', '.join(missing)}. Sheet not loaded; "
                            f"dependent views are disabled until the columns are mapped.")
        return StandardizedSource(rep)

    # period: sheet-level resolution (title block + sheet name + file name)
    cands = (P.scan_block(raw, sheet_name, insp.likely_header_row) + P.scan_text(sheet_name, "sheet name")
             + P.scan_text(Path(ing.file_name).stem, "file name"))
    res = P.resolve(cands)
    rep.period_state, rep.period_key, rep.period_detail = res.state, res.key, res.describe()

    # unit hint: scaling is NOT applied. TODO(data): unit normalisation
    blob = " ".join(str(v) for v in raw.iloc[:(insp.likely_header_row or 0) + 1].to_numpy().ravel()
                    if isinstance(v, str))
    if (m := _UNIT.search(blob)):
        rep.warnings.append(f"Sheet mentions units ('{m.group(0)}'). Values are loaded as-is, NOT rescaled. TODO(data)")

    out = _passthrough(table, cms, schema, res, rep) if schema.passthrough \
        else _structured(table, cms, schema, res, rep)
    rep.status, rep.rows_out = "LOADED", len(out)
    return StandardizedSource(rep, out)


def _num_series(s: pd.Series, cm: ColMap, rep: SourceReport) -> pd.Series:
    vals = s.map(to_number)
    from_text = s.map(lambda v: isinstance(v, str)) & vals.notna()
    bad = s.map(lambda v: not _is_blank(v)) & vals.isna()
    if from_text.any():
        rep.actions.append(f"Converted {int(from_text.sum())} text value(s) in '{cm.raw}' to numbers.")
    if bad.any():
        ex = ", ".join(repr(x) for x in s[bad].astype(str).head(3))
        rep.warnings.append(f"{int(bad.sum())} value(s) in '{cm.raw}' could not be read as numbers "
                            f"and were kept as null (e.g. {ex}).")
    if cm.field == "profit_margin" and vals.notna().any() and vals.abs().max() <= 1:
        vals = vals * 100
        rep.actions.append(f"'{cm.raw}' looked like fractions (max <= 1); converted to percent. Assumption.")
    return vals


def _group_key(cm: ColMap, res: P.PeriodResolution, has_period_col: bool):
    if cm.tag is None:
        return "__ROW__" if has_period_col else res.key
    if cm.tag.kind == "full":
        return cm.tag.key
    return f"{res.key[:4]}-{cm.tag.month:02d}" if res.key else None   # month-only header: year from sheet


def _structured(frame, cms, schema, res, rep) -> pd.DataFrame:
    fields = {f.name: f for f in schema.fields}
    metric_cms = [c for c in cms if fields[c.field].dtype in ("number", "percent")]
    text_cms = {c.field: c for c in cms if fields[c.field].dtype == "text"}
    period_cm = next((c for c in cms if c.field == "period"), None)

    used = [c.raw for c in cms]
    body = frame[~frame[used].map(_is_blank).all(axis=1)]
    base = body[LINEAGE].copy()
    for f, c in text_cms.items():
        base[f] = body[c.raw].map(_clean_text)

    # total / subtotal rows must not be summed again
    is_total = pd.Series(False, index=base.index)
    for f in schema.entities:
        if f in base:
            is_total |= base[f].fillna("").str.contains(_TOTAL)
    if is_total.any():
        rows = ", ".join(map(str, base.loc[is_total, "_source_row"].head(6)))
        rep.actions.append(f"Dropped {int(is_total.sum())} total/subtotal row(s) (source rows {rows}).")
    body, base = body[~is_total], base[~is_total]

    if "vertical" in base and schema.name in ("service", "staff"):          # merged-cell layouts
        sec = base[schema.primary]
        filled = base["vertical"].ffill()
        n = int((base["vertical"].isna() & filled.notna() & sec.notna()).sum())
        base["vertical"] = base["vertical"].where(base["vertical"].notna(), filled.where(sec.notna()))
        if n:
            rep.actions.append(f"Filled {n} blank vertical cell(s) from the row above (merged cells assumed).")
    if "vertical" in base:
        base["vertical"] = base["vertical"].map(lambda v: canonical_vertical(v) if isinstance(v, str) else v)
        unknown = sorted(set(base["vertical"].dropna()) - set(KNOWN_VERTICALS))
        if unknown:
            rep.warnings.append(f"Vertical name(s) not in the master list, kept as-is: {', '.join(unknown)}.")
    no_label = base[schema.primary].isna()
    if no_label.any():
        rep.warnings.append(f"Dropped {int(no_label.sum())} row(s) with no {schema.primary} "
                            f"(source rows {', '.join(map(str, base.loc[no_label, '_source_row'].head(6)))}).")
    body, base = body[~no_label], base[~no_label]

    # one part per period: row-level period column, sheet-level period, or header-embedded period
    groups: dict = {}
    for cm in metric_cms:
        groups.setdefault(_group_key(cm, res, period_cm is not None), []).append(cm)
    if not metric_cms:
        groups[res.key] = []
    parts = []
    for gk, gcms in groups.items():
        part = base.copy()
        supplementary = gk not in ("__ROW__", None) and gk != res.key and all(c.tag is not None for c in gcms)
        if gk == "__ROW__":
            part["period"] = body[period_cm.raw].map(P.parse_period_value)
            part["period_source"] = "row value"
            bad = part["period"].isna()
            if bad.any():
                rep.warnings.append(f"{int(bad.sum())} row(s) have an unreadable period; kept undated.")
        else:
            part["period"] = gk
            part["period_source"] = "header" if supplementary else (res.source or "undated")
            if gk is None and any(c.tag is not None for c in gcms):
                rep.warnings.append("Month-only column headers but no year anywhere; those rows are undated.")
        for cm in gcms:
            part[cm.field] = _num_series(body[cm.raw], cm, rep)
        if supplementary:
            part = part.dropna(subset=[c.field for c in gcms], how="all")
        parts.append(part)
    out = pd.concat(parts, ignore_index=True)
    if res.state in ("UNPARSED", "CONFLICT") and out["period"].isna().any():
        rep.warnings.append(f"Period {res.state}: {res.describe()}. Rows kept but undated; "
                            f"period-dependent features are blocked until confirmed. TODO(frontend)")
    elif res.state == "ABSENT" and out["period"].isna().any() and period_cm is None:
        rep.warnings.append("No period found anywhere; rows kept but undated.")

    for f in schema.fields:                                   # every canonical column exists
        if f.name not in out:
            out[f.name] = np.nan if f.dtype in ("number", "percent") else None
    reported = out["profit_margin"]
    calc = out["profit"] / out["sales"].where(out["sales"] != 0) * 100
    out["profit_margin_reported"], out["profit_margin_calc"] = reported, calc
    out["profit_margin"] = reported.fillna(calc)
    out["profit_margin_source"] = np.where(reported.notna(), "reported", np.where(calc.notna(), "derived", "missing"))

    key = [k for k in schema.key if k in out] + ["period"]
    cmp_cols = key + [c for c in ("transactions", "sales", "profit", "profit_margin_reported") if c in out]
    exact = out.duplicated(subset=cmp_cols, keep="first")
    if exact.any():
        rows = ", ".join(map(str, out.loc[exact, "_source_row"].head(6)))
        rep.actions.append(f"Dropped {int(exact.sum())} exact duplicate row(s) (source rows {rows}).")
        out = out[~exact]
    dup = out.duplicated(subset=key, keep=False)
    out["dq_flags"] = ""
    out.loc[dup, "dq_flags"] = "duplicate_key"
    if dup.any():
        rep.warnings.append(f"{int(dup.sum())} row(s) share a key but have different values; flagged duplicate_key.")

    lead = ["period", "period_source"] + [f.name for f in schema.fields if f.name != "period"]
    rest = [c for c in out.columns if c not in lead + LINEAGE]
    return out[lead + rest + LINEAGE].reset_index(drop=True)


def _passthrough(frame, cms, schema, res, rep) -> pd.DataFrame:
    out = frame.rename(columns={c.raw: c.field for c in cms})
    data_cols = [c for c in out.columns if c not in LINEAGE]
    out = out[~out[data_cols].map(_is_blank).all(axis=1)].copy()
    for c in data_cols:
        out[c] = out[c].map(lambda v: _clean_text(v) if isinstance(v, str) else v)
    for f in schema.fields:
        if f.dtype == "date" and f.name in out:
            parsed = pd.to_datetime(out[f.name], errors="coerce", dayfirst=True)
            bad = parsed.isna() & out[f.name].notna()
            if bad.any():
                rep.warnings.append(f"{int(bad.sum())} unreadable date(s) in '{f.name}' kept as null.")
            out[f.name] = parsed
    if "period" in out:
        out["period"] = out["period"].map(P.parse_period_value)
        out["period_source"] = "row value"
    else:
        out["period"], out["period_source"] = res.key, (res.source or "undated")
        if res.state in ("UNPARSED", "CONFLICT"):
            rep.warnings.append(f"Period {res.state}: {res.describe()}. Rows kept but undated. TODO(frontend)")
    lead = ["period", "period_source"]
    return out[lead + [c for c in out.columns if c not in lead + LINEAGE] + LINEAGE].reset_index(drop=True)
