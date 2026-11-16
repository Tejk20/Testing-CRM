"""Reconciliation over standardized tables. Pure: Dataset in, DataFrame out.

Ported from app.py's financial_validation(), with three changes: checks run per
period (a July staff sheet is never compared with an August summary), every row
points at the exact source rows involved, and a missing comparison is reported as
'Cannot check' instead of being skipped silently. Tolerances are screening values,
not accounting policy.
"""
from __future__ import annotations

from typing import Optional

import pandas as pd

from engine.dataset import UNDATED, Dataset

METRICS = (("Transactions", "transactions"), ("Sales", "sales"), ("Profit", "profit"))
COLUMNS = ["Period", "Check", "Vertical", "Summary value", "Detail value", "Difference",
           "Status", "Explanation", "Source"]


def _slice(df: pd.DataFrame, period: str) -> pd.DataFrame:
    if df.empty:
        return df
    return df[df["period"].isna()] if period == UNDATED else df[df["period"] == period]


def _ranges(nums: list) -> str:
    nums, out = sorted(set(int(n) for n in nums)), []
    i = 0
    while i < len(nums):
        j = i
        while j + 1 < len(nums) and nums[j + 1] == nums[j] + 1:
            j += 1
        out.append(str(nums[i]) if i == j else f"{nums[i]}-{nums[j]}")
        i = j + 1
    return ",".join(out)


def _ref(df: pd.DataFrame) -> str:
    if df.empty:
        return "—"
    return "; ".join(f"{f} › {s} rows {_ranges(g['_source_row'])}"
                     for (f, s), g in df.groupby(["_source_file", "_source_sheet"], sort=False))


def _row(period, check, vertical, summary, detail, status, why, source, diff=None):
    return {"Period": period, "Check": check, "Vertical": vertical, "Summary value": summary,
            "Detail value": detail, "Difference": diff, "Status": status, "Explanation": why, "Source": source}


def run_checks(ds: Dataset, period: Optional[str] = None) -> pd.DataFrame:
    V, S, SV = ds.tables["vertical"], ds.tables["staff"], ds.tables["service"]
    if V.empty:
        return pd.DataFrame([_row("—", "Vertical summary", "All", None, None, "Cannot check",
                                  "No vertical summary rows were loaded.", "—")], columns=COLUMNS)
    periods = [p for p in ds.periods if p in set(V["period"].dropna())]
    if V["period"].isna().any():
        periods.append(UNDATED)
    rows = []
    for p in periods:
        if period and p != period:
            continue
        v = _slice(V, p)
        for label, D in (("Staff", S), ("Service detail", SV)):
            d = _slice(D, p)
            if d.empty:
                rows.append(_row(p, f"{label} vs vertical", "All", None, None, "Cannot check",
                                 f"No {label.lower()} rows for this period.", "—"))
                continue
            for vert in sorted(v["vertical"].dropna().unique()):
                vr, dr = v[v["vertical"] == vert], d[d["vertical"] == vert]
                if dr.empty:
                    continue
                for mlabel, col in METRICS:
                    a, b = vr[col].sum(min_count=1), dr[col].sum(min_count=1)
                    if pd.isna(a) or pd.isna(b):
                        continue
                    diff, tol = b - a, max(1.0, abs(a) * 0.001)
                    rows.append(_row(
                        p, f"{label} vs vertical {mlabel}", vert, a, b,
                        "PASS" if abs(diff) <= tol else "REVIEW",
                        f"{label} total minus vertical summary; review scope/definitions if non-zero.",
                        f"Summary: {_ref(vr)} | Detail: {_ref(dr)}", diff))
        for _, r in v.iterrows():                               # reported vs calculated margin
            rep, calc = r["profit_margin_reported"], r["profit_margin_calc"]
            if pd.notna(rep) and pd.notna(calc):
                diff = rep - calc
                rows.append(_row(p, "Reported vs calculated margin", r["vertical"], rep, calc,
                                 "PASS" if abs(diff) <= 0.15 else "REVIEW",
                                 "Difference in percentage points; calculated = profit ÷ sales.",
                                 _ref(v[v.index == r.name]), diff))
    for name, T in (("vertical", V), ("service", SV), ("staff", S)):    # duplicate keys left by cleaning
        if not T.empty and "dq_flags" in T:
            for p, g in T[T["dq_flags"] == "duplicate_key"].groupby(T["period"].fillna(UNDATED)):
                if period and p != period:
                    continue
                rows.append(_row(p, f"Duplicate key in {name} table", "All", None, None, "REVIEW",
                                 "Rows share a key but have different values; totals may double count.", _ref(g)))
    if not rows:
        rows.append(_row(period or "—", "Financial reconciliation", "All", None, None, "Cannot check",
                         "Nothing comparable for this selection.", "—"))
    return pd.DataFrame(rows, columns=COLUMNS)