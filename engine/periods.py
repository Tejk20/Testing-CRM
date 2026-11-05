"""Period detection and parsing.

A period is a calendar month, keyed 'YYYY-MM'. Detection never silently picks a
value. Every sheet resolves to exactly one of four states:

  FOUND     one unambiguous month
  UNPARSED  period-like text exists but cannot be turned into a month
            (month with no year, fiscal-year labels, ...). Raw text is kept.
  CONFLICT  two sources disagree (title says Oct 2026, file name says Sep)
  ABSENT    a real scan of every location found nothing

Fiscal-year labels and YTD handling are deliberately deferred: TODO(data).
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, Optional

import pandas as pd
from openpyxl.utils import get_column_letter

_M = (r"(?<![a-z])(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?"
      r"|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])")
MONTH_NUM = {"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
             "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12}

_FY = re.compile(r"(?<![a-z])fy\s*'?(?:20)?\d{2}\s*[-/–]\s*(?:20)?\d{2}(?!\d)", re.I)
_MON_YEAR4 = re.compile(_M + r"[\s,.\-/']*(20\d{2})(?!\d)", re.I)
_MON_YEAR2 = re.compile(_M + r"\s*[-'’]\s*(\d{2})(?!\d)", re.I)
_YEAR_MON = re.compile(r"(?<!\d)(20\d{2})\s*[-/.]\s*(0?[1-9]|1[0-2])(?!\d)(?![-/.]\d)")
_MON_NUM_YEAR = re.compile(r"(?<![\d/.\-])(0?[1-9]|1[0-2])\s*[-/.]\s*(20\d{2})(?!\d)")
_MON_ONLY = re.compile(_M, re.I)
_ISO_DATE = re.compile(r"(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?")
_DMY_DATE = re.compile(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})")
_LABEL = re.compile(r"^(reporting\s+|report\s+)?(period|month|date|as\s+on|as\s+of|for\s+the\s+month(\s+of)?)\s*:?$", re.I)


def period_key(year: int, month: int) -> Optional[str]:
    return f"{year:04d}-{month:02d}" if 2000 <= year <= 2100 and 1 <= month <= 12 else None


def shift_period(key: str, months: int) -> str:
    total = int(key[:4]) * 12 + int(key[5:7]) - 1 + months
    return f"{total // 12:04d}-{total % 12 + 1:02d}"


@dataclass
class PeriodHit:
    key: Optional[str]          # 'YYYY-MM' for kind == "full"
    month: Optional[int]
    kind: str                   # full | month_only | unsupported
    span: tuple[int, int]
    raw: str


@dataclass
class PeriodCandidate:
    raw: str
    key: Optional[str]
    month: Optional[int]
    kind: str
    location: str
    scope: str = "title"        # title | name


@dataclass
class PeriodResolution:
    state: str                  # FOUND | UNPARSED | CONFLICT | ABSENT
    key: Optional[str]
    source: Optional[str]
    candidates: list[PeriodCandidate] = field(default_factory=list)

    def describe(self) -> str:
        if self.state == "FOUND":
            return f"{self.key} (from {self.source})"
        if not self.candidates:
            return "no period found anywhere"
        return "; ".join(f"'{c.raw}' at {c.location}" + ("" if c.key is None else f" = {c.key}")
                         for c in self.candidates)


def find_period(text: Any) -> Optional[PeriodHit]:
    """First period-like fragment in a string, full forms before partial ones."""
    if not isinstance(text, str):
        return None
    t = text.replace("_", " ")          # same length, so spans index the original
    m = _FY.search(t)
    if m:
        return PeriodHit(None, None, "unsupported", m.span(), m.group(0))   # TODO(data): fiscal-year periods
    for rx, two_digit in ((_MON_YEAR4, False), (_MON_YEAR2, True)):
        m = rx.search(t)
        if m:
            year = int(m.group(2)) + (2000 if two_digit else 0)
            mon = MONTH_NUM[m.group(1)[:3].lower()]
            key = period_key(year, mon)
            if key:
                return PeriodHit(key, mon, "full", m.span(), m.group(0))
    m = _YEAR_MON.search(t)
    if m and (key := period_key(int(m.group(1)), int(m.group(2)))):
        return PeriodHit(key, int(m.group(2)), "full", m.span(), m.group(0))
    m = _MON_NUM_YEAR.search(t)
    if m and (key := period_key(int(m.group(2)), int(m.group(1)))):
        return PeriodHit(key, int(m.group(1)), "full", m.span(), m.group(0))
    m = _MON_ONLY.search(t)
    if m:
        return PeriodHit(None, MONTH_NUM[m.group(1)[:3].lower()], "month_only", m.span(), m.group(0))
    return None


def _blank(v: Any) -> bool:
    if v is None:
        return True
    if isinstance(v, str):
        return not v.strip()
    try:
        return bool(pd.isna(v))
    except (TypeError, ValueError):
        return False


def parse_period_value(v: Any) -> Optional[str]:
    """Row-level cell -> 'YYYY-MM' or None. Accepts real dates, Excel serials, text."""
    if _blank(v) or isinstance(v, bool):
        return None
    if isinstance(v, (datetime, date, pd.Timestamp)):
        return period_key(v.year, v.month)
    if isinstance(v, (int, float)):
        if 30000 <= v <= 80000:                      # Excel date serial
            d = pd.Timestamp("1899-12-30") + pd.Timedelta(days=float(v))
            return period_key(d.year, d.month)
        return None
    s = str(v).strip()
    hit = find_period(s)
    if hit and hit.kind == "full":
        return hit.key
    m = _ISO_DATE.fullmatch(s)
    if m:
        return period_key(int(m.group(1)), int(m.group(2)))
    m = _DMY_DATE.fullmatch(s)
    if m:                                            # Indian convention: day first
        return period_key(int(m.group(3)), int(m.group(2)))
    return None


def scan_text(text: str, location: str) -> list[PeriodCandidate]:
    """Candidates from a sheet name or file name (scope 'name')."""
    hit = find_period(text)
    return [PeriodCandidate(str(text), hit.key, hit.month, hit.kind, location, "name")] if hit else []


def scan_block(raw: pd.DataFrame, sheet_name: str, upto: Optional[int]) -> list[PeriodCandidate]:
    """Candidates from the title/metadata rows above the header (or the first 15 rows)."""
    out: list[PeriodCandidate] = []
    n = min(upto if upto is not None else 15, len(raw), 40)
    for r in range(n):
        after_label = False
        for c, v in enumerate(raw.iloc[r].tolist()):
            if _blank(v):
                continue
            loc = f"{sheet_name}!{get_column_letter(c + 1)}{r + 1}"
            if isinstance(v, str):
                if _LABEL.match(v.strip()):
                    after_label = True
                    continue
                hit = find_period(v)
                if hit:
                    out.append(PeriodCandidate(v.strip(), hit.key, hit.month, hit.kind, loc))
            elif after_label:                        # real date / serial next to a 'Period' label
                key = parse_period_value(v)
                if key:
                    out.append(PeriodCandidate(str(v), key, int(key[5:]), "full", loc))
            after_label = False
    return out


def resolve(cands: list[PeriodCandidate]) -> PeriodResolution:
    full = {c.key for c in cands if c.kind == "full"}
    if len(full) == 1:
        key = next(iter(full))
        month = int(key[5:])
        # a file/sheet name naming a *different* month is a contradiction, not noise
        clash = [c for c in cands if c.kind == "month_only" and c.scope == "name" and c.month != month]
        if clash:
            return PeriodResolution("CONFLICT", None, None, cands)
        locs = list(dict.fromkeys(c.location for c in cands if c.key == key))
        return PeriodResolution("FOUND", key, ", ".join(locs), cands)
    if len(full) > 1:
        return PeriodResolution("CONFLICT", None, None, cands)
    if cands:
        return PeriodResolution("UNPARSED", None, None, cands)
    return PeriodResolution("ABSENT", None, None, [])
