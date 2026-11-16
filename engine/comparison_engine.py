"""Layer 2 analytics from period-keyed rows: MoM, YoY, monthly series, readiness.

Nothing is interpolated. A comparison whose earlier period is not loaded is simply
unavailable, and a note says why.
"""
from __future__ import annotations

from typing import Optional

import pandas as pd

from engine.periods import shift_period

_HIST_COLS = ["Vertical", "Comparison", "Earlier profit", "Later profit", "Absolute change", "Change %"]


def period_comparison(vertical: pd.DataFrame, as_of: Optional[str] = None):
    """Profit change per vertical vs previous month (MoM) and same month last year (YoY).
    Returns (DataFrame in the shape app.py already renders, list of notes)."""
    notes: list = []
    empty = pd.DataFrame(columns=_HIST_COLS)
    if vertical is None or vertical.empty:
        return empty, notes
    df = vertical[vertical["period"].notna()]
    have = sorted(df["period"].unique())
    if not have:
        return empty, ["No dated rows; comparisons need a confirmed period."]
    as_of = as_of if as_of in have else have[-1]
    now = df[df["period"] == as_of].groupby("vertical")["profit"].sum(min_count=1)
    rows = []
    for label, earlier in (("MoM", shift_period(as_of, -1)), ("YoY", shift_period(as_of, -12))):
        if earlier not in have:
            notes.append(f"{label} unavailable: {earlier} is not loaded.")
            continue
        before = df[df["period"] == earlier].groupby("vertical")["profit"].sum(min_count=1)
        for v, later in now.items():
            prev = before.get(v)
            if pd.isna(later) or prev is None or pd.isna(prev):
                continue
            rows.append({"Vertical": v, "Comparison": f"{as_of} vs {earlier} ({label})",
                         "Earlier profit": prev, "Later profit": later, "Absolute change": later - prev,
                         "Change %": (later / prev - 1) * 100 if prev else float("nan")})
    return pd.DataFrame(rows, columns=_HIST_COLS), notes


def monthly_series(vertical: pd.DataFrame) -> pd.DataFrame:
    """period x vertical sales/profit, for trend charts. Dated rows only."""
    if vertical is None or vertical.empty:
        return pd.DataFrame(columns=["period", "vertical", "sales", "profit"])
    d = vertical[vertical["period"].notna()]
    return (d.groupby(["period", "vertical"])[["sales", "profit"]].sum(min_count=1)
             .reset_index().sort_values("period"))


def analytics_readiness(periods: list) -> dict:
    """Which layers the loaded history supports. Layer 3 needs >= 12 contiguous months."""
    ps = sorted(set(periods))
    idx = [int(p[:4]) * 12 + int(p[5:7]) for p in ps]
    longest = run = 1 if idx else 0
    for a, b in zip(idx, idx[1:]):
        run = run + 1 if b == a + 1 else 1
        longest = max(longest, run)
    gaps = [shift_period(ps[0], k) for k in range(1, idx[-1] - idx[0])
            if shift_period(ps[0], k) not in ps] if ps else []
    return {"periods": len(ps), "longest_contiguous": longest, "gaps": gaps,
            "layer2": longest >= 2, "layer3": longest >= 12}