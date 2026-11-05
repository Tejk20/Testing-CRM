"""Generate test workbooks (.xlsx / .xlsm) for the SunRaj app.  Run from the project root:

    python scripts/seed_data.py            # writes to data/imports/ (git-ignored)

Four files, deliberately different layouts, 24 contiguous months in total:
  1. SunRaj_MIS_Oct2026.xlsx             current month, starter layout (title rows, month-bound headers,
                                         total rows, merged-style labels, rupee strings, all six sheets)
  2. SunRaj_History_2024-11_to_2026-08.xlsm   22 months, period-per-row sheets (vertical/staff/service)
  3. Dept_Summary_Sep2026.xlsm           alternate headers (Particulars / Count / Net Sales), 'Sep-26'
  4. ZZ_edge_case_no_period.xlsx         no usable period, fiscal label, '(₹ in Lakhs)', junk values
Planted discrepancies are printed at the end so you know what the checks should find.
"""
from __future__ import annotations

import argparse
import io
import zipfile
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

VERTICALS = {   # monthly base sales (₹), margin %, avg ticket, seasonal amplitude, seasonal phase
    "Ticketing": dict(sales=9_800_000, margin=6.9, avg=17_800, amp=0.12, phase=8),
    "Holidays": dict(sales=2_100_000, margin=13.0, avg=38_000, amp=0.25, phase=2),
    "Visa": dict(sales=1_150_000, margin=22.6, avg=9_500, amp=0.15, phase=0),
    "Other Income": dict(sales=15_000, margin=76.5, avg=870, amp=0.05, phase=1),
    "Service Charge": dict(sales=50_000, margin=84.7, avg=6_900, amp=0.05, phase=3),
}
SERVICES = {
    "Ticketing": {"Domestic Air": 45, "International Air": 35, "Rail": 12, "Bus & Others": 8},
    "Holidays": {"Domestic Packages": 40, "International Packages": 45, "Hotels & Cruises": 15},
    "Visa": {"Tourist Visa": 55, "Business Visa": 25, "Transit & Others": 20},
    "Other Income": {"Forex": 60, "Insurance": 40},
    "Service Charge": {"Service Charge": 100},
}
STAFF = {
    "Ticketing": ["Rohan Mehta", "Priya Nair", "Amit Desai", "Sneha Kulkarni"],
    "Holidays": ["Vikram Shah", "Neha Joshi", "Karan Patil"],
    "Visa": ["Pooja Iyer", "Arjun Rao", "Divya Menon"],
    "Other Income": ["Sanjay Gupta"],
    "Service Charge": ["Anita Pawar"],
}
PERIODS = [str(p) for p in pd.period_range("2024-11", "2026-10", freq="M")]
HISTORY = [p for p in PERIODS if p <= "2026-08"]


def split(total, weights, decimals=0):
    w = np.asarray(weights, float)
    w = w / w.sum()
    parts = [round(float(total) * x, decimals) for x in w[:-1]]
    parts.append(round(float(total) - sum(parts), decimals))
    return [int(x) for x in parts] if decimals == 0 else parts


def make_figures(rng):
    figs = {}
    for t, p in enumerate(PERIODS):
        month = int(p[5:])
        for v, c in VERTICALS.items():
            season = 1 + c["amp"] * np.sin(2 * np.pi * (month - c["phase"]) / 12)
            sales = int(round(c["sales"] * 1.011 ** t * season * rng.lognormal(0, 0.04)))
            profit = round(sales * c["margin"] * rng.normal(1, 0.06) / 100, 2)
            txn = max(1, int(round(sales / (c["avg"] * rng.normal(1, 0.05)))))
            figs[(p, v)] = dict(sales=sales, profit=profit, txn=txn)
    return figs


def make_detail(rng, figs, p):
    """Service and staff rows that add up exactly to the vertical totals."""
    svc, stf = [], []
    for v in VERTICALS:
        f = figs[(p, v)]
        names = list(SERVICES[v])
        w = np.array([SERVICES[v][n] for n in names]) * rng.normal(1, 0.08, len(names))
        for n, s, pr, t in zip(names, split(f["sales"], w), split(f["profit"], w * rng.normal(1, 0.1, len(w)), 2),
                               split(f["txn"], w)):
            svc.append(dict(vertical=v, service=n, txn=t, sales=s, profit=pr))
        people = STAFF[v]
        w = rng.lognormal(0, 0.25, len(people))
        for n, s, pr, t in zip(people, split(f["sales"], w), split(f["profit"], w, 2), split(f["txn"], w)):
            stf.append(dict(employee=n, vertical=v, txn=t, sales=s, profit=pr))
    return svc, stf


def _margin(profit, sales):
    return round(profit / sales * 100, 2) if sales else None


def _xlsx(sheets: dict, titles: dict | None = None, startrow: dict | None = None) -> bytes:
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as w:
        for name, df in sheets.items():
            df.to_excel(w, sheet_name=name, index=False, startrow=(startrow or {}).get(name, 0))
            for cell, value in (titles or {}).get(name, {}).items():
                w.sheets[name][cell] = value
    return buf.getvalue()


def _save(path: Path, data: bytes, macro: bool = False):
    if not macro:
        path.write_bytes(data)
        return
    # macro-enabled container type (no VBA inside), so the file really is an .xlsm
    with zipfile.ZipFile(io.BytesIO(data)) as zin, zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            blob = zin.read(item.filename)
            if item.filename == "[Content_Types].xml":
                blob = blob.replace(b"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
                                   b"application/vnd.ms-excel.sheet.macroEnabled.main+xml")
            zout.writestr(item, blob)


# ------------------------------------------------------------------ file 1
def october_workbook(rng, figs):
    p, prev = "2026-10", "2026-09"
    ytd = {v: round(sum(figs[(q, v)]["profit"] for q in PERIODS if "2026-04" <= q <= p), 2) for v in VERTICALS}
    vrows = []
    for v in VERTICALS:
        f = figs[(p, v)]
        vrows.append({"Vertical": v, "Transaction Count": f["txn"], "October Sales or Value": f["sales"],
                      "October Profit": f["profit"], "Profit Margin": round(f["profit"] / f["sales"], 4),
                      "September 2026 Profit": figs[(prev, v)]["profit"], "YTD October 2026 Profit": ytd[v]})
    vrows[0]["Profit Margin"] = 0.0791                                  # PLANT: Ticketing margin typo
    tot = {k: sum(r[k] for r in vrows) for k in ("Transaction Count", "October Sales or Value", "October Profit")}
    vrows.append({"Vertical": "Total", **tot, "Profit Margin": round(tot["October Profit"] / tot["October Sales or Value"], 4)})
    vert = pd.DataFrame(vrows)

    svc, stf = make_detail(rng, figs, p)
    srows = []
    for r in svc:
        if r["service"] == "Hotels & Cruises":
            continue                                                    # PLANT: Holidays service row missing
        srows.append({"Parent Vertical": "Air Ticketing" if r["vertical"] == "Ticketing" else r["vertical"],
                      "Service Category": r["service"], "Transaction Count": r["txn"],
                      "October Sales or Value": r["sales"], "October Profit": r["profit"],
                      "Profit Margin": _margin(r["profit"], r["sales"])})
    srows[2]["Transaction Count"] = None                                # null preserved, not zero
    srows.insert(4, {"Parent Vertical": "Ticketing Total", "Service Category": None})   # subtotal row
    service = pd.DataFrame(srows)

    trows, seen = [], set()
    for r in stf:
        if r["employee"] == "Pooja Iyer":
            r["sales"] -= 12_500                                        # PLANT: Visa staff sales short by 12,500
        sales = f"₹{r['sales']:,}" if r["employee"] == "Priya Nair" else r["sales"]   # messy rupee string
        trows.append({"Employee": r["employee"], "Vertical": None if r["vertical"] in seen else r["vertical"],
                      "Transaction Count": r["txn"], "Sales / Net Sales": sales, "Profit": r["profit"],
                      "Profit Margin": _margin(r["profit"], r["sales"]),
                      "Reconciliation Status": "Under review" if r["employee"] == "Pooja Iyer" else "Matched"})
        seen.add(r["vertical"])
    trows.insert(5, dict(trows[4]))                                     # PLANT: exact duplicate row (cleaned)
    staff = pd.DataFrame(trows)

    cats, types = ["Corporate", "Retail", "Agent", "Online"], ["Existing", "New"]
    cust = pd.DataFrame({"Customer_ID": [f"C{i:04d}" for i in range(1, 61)],
                         "Category": rng.choice(cats, 60), "Client_Type": rng.choice(types, 60, p=[.8, .2]),
                         "Acquisition_Date": [datetime(2022 + int(rng.integers(0, 5)), int(rng.integers(1, 13)),
                                                       int(rng.integers(1, 28))) for _ in range(60)]})
    cust.loc[[7, 19, 33, 41], "Acquisition_Date"] = pd.NaT             # blanks stay blank
    new = pd.DataFrame({"Customer_ID": [f"N{i}" for i in range(1001, 1025)],
                        "Category": rng.choice(cats, 24), "Client_Type": "New",
                        "Acquisition_Date": [datetime(2026, 10, int(rng.integers(1, 29))) for _ in range(24)],
                        "Source": rng.choice(["Referral", "Walk-in", "Website", "Corporate tie-up"], 24)})
    dq = pd.DataFrame({
        "Exception_ID": [f"EX-{i:03d}" for i in range(1, 9)],
        "Rule_Name": ["Margin mismatch", "Missing transaction count", "Staff vs vertical sales", "Duplicate row",
                      "Service detail incomplete", "Unmapped vertical", "Negative profit", "Late posting"],
        "Severity": ["Medium", "Low", "High", "Low", "High", "Medium", "Critical", "Low"],
        "Status": ["Open", "Open", "Open", "Resolved", "Open", "Closed", "Open", "Resolved"],
        "Flagged_Row": [5, 7, 11, 9, 13, 3, 6, 4],
        "Description": ["Reported vs calculated margin differs", "Blank in Service_Detail", "Visa staff total short",
                        "Repeated staff row", "Holidays services do not add up", "Name not in master list",
                        "Check cost postings", "Booked after cut-off"]})
    titles = {"Vertical_Performance": {"A1": "SUNRAJ TRAVELS — INTERNAL MIS", "A2": "Reporting Period", "B2": "October 2026"}}
    return _xlsx({"Vertical_Performance": vert, "Service_Detail": service, "Staff_Performance": staff,
                  "Customer_Categories": cust, "New_Clients": new, "Data_Quality": dq},
                 titles, {"Vertical_Performance": 3})


# ------------------------------------------------------------------ file 2
def history_workbook(rng, figs):
    vrows, srows, trows = [], [], []
    for i, p in enumerate(HISTORY):
        shown = datetime.strptime(p, "%Y-%m").strftime("%b-%y") if i % 7 == 3 else datetime.strptime(p, "%Y-%m")
        for v in VERTICALS:
            f = figs[(p, v)]
            vrows.append({"Period": shown, "Vertical": v, "Transactions": f["txn"], "Sales": f["sales"], "Profit": f["profit"]})
        svc, stf = make_detail(rng, figs, p)
        srows += [{"Period": shown, "Parent Vertical": r["vertical"], "Service Category": r["service"],
                   "Transactions": r["txn"], "Sales": r["sales"], "Profit": r["profit"]} for r in svc]
        for r in stf:
            sales = r["sales"] + (50_000 if p == "2025-06" and r["employee"] == "Vikram Shah" else 0)  # PLANT
            trows.append({"Period": shown, "Employee": r["employee"], "Vertical": r["vertical"],
                          "Transactions": r["txn"], "Sales": sales, "Profit": r["profit"]})
    return _xlsx({"Historical Financials": pd.DataFrame(vrows), "Staff_History": pd.DataFrame(trows),
                  "Service_History": pd.DataFrame(srows)})


# ------------------------------------------------------------------ file 3
def september_workbook(rng, figs):
    p = "2026-09"
    alt = {"Ticketing": "Air Ticketing", "Holidays": "Holiday Packages", "Visa": "Visa Services",
           "Other Income": "Other Income", "Service Charge": "Service Charges"}
    rows = [{"Particulars": alt[v], "Count": figs[(p, v)]["txn"], "Net Sales": figs[(p, v)]["sales"],
             "Profit": figs[(p, v)]["profit"]} for v in VERTICALS]
    rows.append({"Particulars": "Grand Total", "Count": sum(r["Count"] for r in rows),
                 "Net Sales": sum(r["Net Sales"] for r in rows), "Profit": round(sum(r["Profit"] for r in rows), 2)})
    _, stf = make_detail(rng, figs, p)
    staff = pd.DataFrame([{"Employee": r["employee"], "Vertical": alt[r["vertical"]], "Count": r["txn"],
                           "Net Sales": r["sales"], "Profit": r["profit"]} for r in stf])
    t = {"A1": "SUNRAJ SALES REPORT", "A2": "Reporting Period", "B2": "Sep-26"}
    return _xlsx({"Sales": pd.DataFrame(rows), "Staff": staff}, {"Sales": t, "Staff": t}, {"Sales": 2, "Staff": 2})


# ------------------------------------------------------------------ file 4
def edge_case_workbook(figs):
    p = "2026-10"
    rows = [{"Vertical": v, "Sales": round(figs[(p, v)]["sales"] / 1e5, 2),
             "Profit": round(figs[(p, v)]["profit"] / 1e5, 2),
             "Margin": f"{figs[(p, v)]['profit'] / figs[(p, v)]['sales'] * 100:.1f}%"} for v in VERTICALS]
    rows[3]["Sales"] = "n/a"                                            # junk value -> null + warning
    t = {"A1": "SUNRAJ MIS — FY 2026-27 (₹ in Lakhs)"}
    return _xlsx({"Vertical Summary": pd.DataFrame(rows)}, {"Vertical Summary": t}, {"Vertical Summary": 2})


def generate(out_dir="data/imports", seed: int = 42) -> list[Path]:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(seed)
    figs = make_figures(rng)
    plan = [("SunRaj_MIS_Oct2026.xlsx", october_workbook(rng, figs), False),
            ("SunRaj_History_2024-11_to_2026-08.xlsm", history_workbook(rng, figs), True),
            ("Dept_Summary_Sep2026.xlsm", september_workbook(rng, figs), True),
            ("ZZ_edge_case_no_period.xlsx", edge_case_workbook(figs), False)]
    paths = []
    for name, data, macro in plan:
        _save(out / name, data, macro)
        paths.append(out / name)
    return paths


MANIFEST = """Planted issues the checks should find:
  Oct 2026   Ticketing reported margin 7.91% vs ~6.9% calculated          -> margin REVIEW
  Oct 2026   Visa staff sales short by ₹12,500                            -> Staff vs vertical Sales REVIEW
  Oct 2026   Holidays 'Hotels & Cruises' missing from Service_Detail      -> Service vs vertical REVIEW
  Oct 2026   Blank Rail txn count (kept NULL, not 0)                        -> Service vs vertical Transactions REVIEW (Ticketing)
  Oct 2026   Exact duplicate staff row, subtotal rows, ₹ string          -> cleaned, listed in the actions log
  Jun 2025   Vikram Shah (Holidays) sales +₹50,000                        -> Staff vs vertical Sales REVIEW
  Edge file  no period (FY label only), lakhs, 'n/a' -> UNPARSED, undated, warnings
"""

if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", default="data/imports")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()
    for f in generate(args.out, args.seed):
        print(f"wrote {f}  ({f.stat().st_size / 1024:.0f} KB)")
    print("\n" + MANIFEST)
