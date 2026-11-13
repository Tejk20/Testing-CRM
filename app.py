import io
import os
import re
import sqlite3
from pathlib import Path
from typing import Optional

import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st
from engine.email_templates import EMAIL_TEMPLATES
from outbound_campaign import (
    DB_PATH,
    CampaignConfigurationError,
    import_customers,
    trigger_outbound_campaign,
)


def campaign_secure_setting(name: str) -> str | None:
    value = os.getenv(name)
    secrets_path = Path(__file__).resolve().parent / ".streamlit" / "secrets.toml"
    if secrets_path.is_file():
        value = value or st.secrets.get(name)
    return value


def campaign_webhook_url() -> str | None:
    return campaign_secure_setting("MAKE_OUTBOUND_WEBHOOK_URL")

# ============================================================
# SUNRAJ INTELLIGENCE — Local prototype
# Brand: Forest #19351D | Orange #F36B21 | Green #269B20
#         Canvas #F7F8F4 | Champagne #E7C76A
# ============================================================

FOREST = "#19351D"
ORANGE = "#F36B21"
GREEN = "#269B20"
GOLD = "#E7C76A"
CANVAS = "#F7F8F4"
MUTED = "#687168"
WHITE = "#FFFFFF"
BORDER = "#E4E9E1"

st.set_page_config(
    page_title="SunRaj Intelligence",
    page_icon="✦",
    layout="wide",
    initial_sidebar_state="expanded",
)

# -------------------------- DESIGN --------------------------
st.markdown(
    f"""
    <style>
    @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap');
    html, body, [class*="css"] {{ font-family: 'DM Sans', sans-serif; }}
    .stApp {{ background: {CANVAS}; color: {FOREST}; }}
    [data-testid="stHeader"] {{ background: rgba(247,248,244,.92); }}
    [data-testid="stSidebar"] {{ background: {FOREST}; }}
    [data-testid="stSidebar"] * {{ color: #FFFFFF; }}
    [data-testid="stSidebar"] [data-testid="stFileUploader"] {{
        background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.22);
        border-radius: 12px; padding: 8px;
    }}
    [data-testid="stSidebar"] [data-testid="stFileUploader"] section {{
        background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.25);
    }}
    [data-testid="stSidebar"] [data-testid="stFileUploader"] button {{
        background: #F36B21 !important; color: #FFFFFF !important;
        border: 1px solid #F36B21 !important; border-radius: 8px !important;
        font-weight: 700 !important;
    }}
    [data-testid="stSidebar"] [data-testid="stFileUploader"] button:hover {{
        background: #D95712 !important; border-color: #D95712 !important;
        color: #FFFFFF !important;
    }}
    [data-testid="stFileUploader"] small, [data-testid="stFileUploader"] span {{
        color: inherit;
    }}
    [data-testid="stSidebar"] hr {{ border-color: rgba(255,255,255,.18); }}
    .brand-kicker {{
        color: {ORANGE}; font-size: 11px; font-weight: 800;
        letter-spacing: 3px; text-transform: uppercase; margin-bottom: 5px;
    }}
    .main-title {{
        color: {FOREST}; font-size: clamp(26px, 3vw, 36px);
        line-height: 1.15; font-weight: 800; margin: 0;
    }}
    .subtitle {{ color: {MUTED}; font-size: 14px; margin-top: 8px; }}
    .section-title {{
        color: {FOREST}; font-size: 18px; font-weight: 800;
        margin: 8px 0 10px 0;
    }}
    .kpi-card {{
        background: {WHITE}; border: 1px solid {BORDER};
        border-top: 4px solid var(--accent); border-radius: 14px;
        padding: 17px 18px 16px 18px; min-height: 120px;
        box-shadow: 0 4px 16px rgba(25,53,29,.035);
    }}
    .kpi-label {{ color: {MUTED}; font-size: 12px; font-weight: 700;
        text-transform: uppercase; letter-spacing: .55px; }}
    .kpi-value {{ color: {FOREST}; font-size: clamp(22px, 2vw, 29px);
        font-weight: 800; margin-top: 12px; line-height: 1.2;
        overflow-wrap: anywhere; }}
    .kpi-foot {{ color: {MUTED}; font-size: 11px; margin-top: 8px; }}
    .notice {{
        background: #FFF9E9; border: 1px solid #F0E2B6;
        border-left: 4px solid {GOLD}; border-radius: 10px;
        padding: 12px 15px; color: {FOREST}; font-size: 13px;
    }}
    .insight {{
        background: {WHITE}; border: 1px solid {BORDER};
        border-radius: 12px; padding: 15px 16px; margin-bottom: 10px;
    }}
    .insight-head {{ color: {FOREST}; font-weight: 800; font-size: 14px; }}
    .insight-body {{ color: #4F5B50; font-size: 13px; margin-top: 5px; }}
    div[data-testid="stMetric"] {{
        background: {WHITE}; border: 1px solid {BORDER};
        padding: 15px; border-radius: 12px;
    }}
    div[data-testid="stDataFrame"] {{
        border: 1px solid {BORDER}; border-radius: 10px; overflow: hidden;
    }}
    .small-muted {{ color: {MUTED}; font-size: 12px; }}
    button[kind="primary"] {{ background: {ORANGE}; border-color: {ORANGE}; }}
    </style>
    """,
    unsafe_allow_html=True,
)

# -------------------------- HELPERS --------------------------
def clean_col(value) -> str:
    return re.sub(r"\s+", " ", str(value).strip()).casefold()


def find_column(df: pd.DataFrame, candidates: list[str]) -> Optional[str]:
    lookup = {clean_col(c): c for c in df.columns}
    for candidate in candidates:
        if clean_col(candidate) in lookup:
            return lookup[clean_col(candidate)]
    return None


def to_num(series: pd.Series) -> pd.Series:
    if series.dtype == object:
        series = series.astype(str).str.replace(",", "", regex=False)
        series = series.str.replace("₹", "", regex=False).str.replace("%", "", regex=False)
        series = series.replace({"": None, "nan": None, "None": None, "-": None})
    return pd.to_numeric(series, errors="coerce")


def inr(value, decimals=0) -> str:
    if pd.isna(value):
        return "—"
    # Indian comma grouping (e.g. ₹1,49,19,685)
    n = float(value)
    sign = "-" if n < 0 else ""
    n = abs(n)
    whole = int(n)
    s = str(whole)
    if len(s) > 3:
        last3, rest = s[-3:], s[:-3]
        groups = []
        while len(rest) > 2:
            groups.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.insert(0, rest)
        s = ",".join(groups + [last3])
    frac = f".{int(round((n - whole) * (10 ** decimals))):0{decimals}d}" if decimals else ""
    return f"{sign}₹{s}{frac}"


def number(value) -> str:
    return "—" if pd.isna(value) else f"{value:,.0f}"


def pct(value) -> str:
    return "—" if pd.isna(value) else f"{value:.1f}%"


def kpi_card(label, value, accent, foot=""):
    st.markdown(
        f"""
        <div class="kpi-card" style="--accent:{accent}">
          <div class="kpi-label">{label}</div>
          <div class="kpi-value">{value}</div>
          <div class="kpi-foot">{foot}</div>
        </div>
        """,
        unsafe_allow_html=True,
    )


def section(title, caption=None):
    st.markdown(f'<div class="section-title">{title}</div>', unsafe_allow_html=True)
    if caption:
        st.markdown(f'<div class="small-muted">{caption}</div>', unsafe_allow_html=True)


def chart_theme(fig, height=350):
    fig.update_layout(
        height=height,
        margin=dict(l=8, r=16, t=20, b=12),
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor=WHITE,
        font=dict(family="DM Sans, sans-serif", color=FOREST, size=12),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
        hoverlabel=dict(bgcolor=FOREST, font_color=WHITE),
    )
    fig.update_xaxes(showgrid=True, gridcolor="#EDF0E9", zeroline=False)
    fig.update_yaxes(showgrid=False, zeroline=False)
    return fig


def read_sheet(book: dict, candidates: list[str]) -> Optional[pd.DataFrame]:
    by_clean = {clean_col(name): df for name, df in book.items()}
    for name in candidates:
        if clean_col(name) in by_clean:
            return by_clean[clean_col(name)].copy()
    return None


def normalise_vertical(df: Optional[pd.DataFrame]) -> pd.DataFrame:
    if df is None or df.empty:
        return pd.DataFrame(columns=["Vertical", "Transactions", "Sales", "Profit", "Profit Margin"])
    vertical = find_column(df, ["Vertical", "Parent Vertical", "Business Vertical"])
    transactions = find_column(df, ["Transaction Count", "Transactions", "Count"])
    sales = find_column(df, ["July Sales or Value", "Sales", "Sales / Net Sales", "Net Sales"])
    profit = find_column(df, ["July Profit", "Profit", "Net Profit"])
    margin = find_column(df, ["Profit Margin", "Margin"])
    if vertical is None or sales is None or profit is None:
        return pd.DataFrame(columns=["Vertical", "Transactions", "Sales", "Profit", "Profit Margin"])
    out = pd.DataFrame()
    out["Vertical"] = df[vertical].astype(str).str.strip()
    out["Transactions"] = to_num(df[transactions]) if transactions else pd.NA
    out["Sales"] = to_num(df[sales])
    out["Profit"] = to_num(df[profit])
    if margin:
        out["Profit Margin"] = to_num(df[margin])
        # If the supplied margin looks like a decimal, convert to percent.
        if out["Profit Margin"].dropna().size and out["Profit Margin"].dropna().abs().median() <= 1:
            out["Profit Margin"] = out["Profit Margin"] * 100
    else:
        out["Profit Margin"] = out["Profit"].div(out["Sales"].replace(0, pd.NA)) * 100
    out = out[out["Vertical"].notna() & (out["Vertical"] != "")]
    out = out.dropna(subset=["Sales", "Profit"])
    out = out[~out["Vertical"].str.casefold().str.contains(r"^(?:grand )?total$", regex=True)]
    return out


def normalise_staff(df: Optional[pd.DataFrame]) -> pd.DataFrame:
    if df is None or df.empty:
        return pd.DataFrame()
    mapping = {
        "Vertical": ["Vertical", "Parent Vertical"],
        "Employee": ["Employee", "Staff", "Staff Name", "Name"],
        "Transactions": ["Transaction Count", "Transactions"],
        "Sales": ["Sales / Net Sales", "July Sales or Value", "Sales", "Net Sales"],
        "Profit": ["Profit", "July Profit"],
        "Profit Margin": ["Profit Margin", "Margin"],
        "Reconciliation Status": ["Reconciliation Status", "Status"],
    }
    out = pd.DataFrame(index=df.index)
    for target, candidates in mapping.items():
        source = find_column(df, candidates)
        if source:
            out[target] = df[source]
    for col in ["Transactions", "Sales", "Profit", "Profit Margin"]:
        if col in out:
            out[col] = to_num(out[col])
    return out


def normalise_service(df: Optional[pd.DataFrame]) -> pd.DataFrame:
    if df is None or df.empty:
        return pd.DataFrame()
    mapping = {
        "Vertical": ["Parent Vertical", "Vertical"],
        "Service Category": ["Service Category", "Service", "Category"],
        "Transactions": ["Transaction Count", "Transactions"],
        "Sales": ["July Sales or Value", "Sales", "Sales / Net Sales"],
        "Profit": ["July Profit", "Profit"],
        "Profit Margin": ["Profit Margin", "Margin"],
    }
    out = pd.DataFrame(index=df.index)
    for target, candidates in mapping.items():
        source = find_column(df, candidates)
        if source:
            out[target] = df[source]
    for col in ["Transactions", "Sales", "Profit", "Profit Margin"]:
        if col in out:
            out[col] = to_num(out[col])
    return out


def normalise_issues(df: Optional[pd.DataFrame]) -> pd.DataFrame:
    if df is None or df.empty:
        return pd.DataFrame()
    return df.copy()


def get_source_data(uploaded) -> tuple[dict, list[str]]:
    book = pd.read_excel(uploaded, sheet_name=None)
    return book, list(book.keys())


def rules_based_insights(verticals: pd.DataFrame, issues: pd.DataFrame) -> list[tuple[str, str]]:
    notes = []
    if verticals.empty:
        return [("Data not mapped yet", "Upload a workbook with a recognised vertical, sales and profit structure. Review the detected columns before using any figures.")]
    sales_total = verticals["Sales"].sum(min_count=1)
    profit_total = verticals["Profit"].sum(min_count=1)
    if pd.notna(sales_total) and sales_total:
        top_sales = verticals.loc[verticals["Sales"].idxmax()]
        notes.append(("Sales concentration", f"{top_sales['Vertical']} has the highest reported sales at {inr(top_sales['Sales'])}. Consider reviewing its sales drivers and whether performance is repeatable."))
    if pd.notna(profit_total):
        top_profit = verticals.loc[verticals["Profit"].idxmax()]
        notes.append(("Profit contribution", f"{top_profit['Vertical']} has the highest reported profit at {inr(top_profit['Profit'])}. Compare its margin and transaction volume before prioritising growth."))
    if "Profit Margin" in verticals and verticals["Profit Margin"].notna().any():
        valid = verticals.dropna(subset=["Profit Margin"])
        low = valid.loc[valid["Profit Margin"].idxmin()]
        notes.append(("Margin review", f"{low['Vertical']} has the lowest reported margin ({pct(low['Profit Margin'])}) among rows with margin data. Verify costs, service charges and source calculations before taking action."))
    if not issues.empty:
        status_col = find_column(issues, ["Status"])
        severity_col = find_column(issues, ["Severity"])
        open_count = len(issues)
        if status_col:
            done_values = {"resolved", "closed", "complete", "completed"}
            open_count = int((~issues[status_col].astype(str).str.casefold().isin(done_values)).sum())
        severe_count = int(issues[severity_col].astype(str).str.casefold().isin({"high", "critical", "severe"}).sum()) if severity_col else 0
        notes.append(("Data quality", f"The workbook contains {open_count} issue(s) not marked resolved/closed and {severe_count} high/critical severity item(s), based on the fields supplied."))
    notes.append(("Decision support", "These are rule-based observations, not an AI forecast. We will add period-aware projections only after confirming consistent historical data and comparable definitions."))
    return notes



def money_num(value):
    """Parse monetary text while preserving missing values as NaN."""
    if pd.isna(value):
        return float("nan")
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(",", "").replace("₹", "").replace("%", "")
    if text in {"", "-", "—", "nan", "None"}:
        return float("nan")
    try:
        return float(text)
    except ValueError:
        return float("nan")


def financial_validation(vertical_raw, service_raw, staff_raw):
    """Return transparent, source-based reconciliation checks; never silently force totals to match."""
    checks = []
    if vertical_raw is None or vertical_raw.empty:
        return pd.DataFrame([{
            "Check": "Vertical summary sheet", "Vertical": "All",
            "Summary value": None, "Detail value": None, "Difference": None,
            "Status": "Cannot check", "Explanation": "No recognised Vertical_Performance sheet."
        }])

    v_vertical = find_column(vertical_raw, ["Vertical", "Parent Vertical", "Business Vertical"])
    v_txn = find_column(vertical_raw, ["Transaction Count", "Transactions", "Count"])
    v_sales = find_column(vertical_raw, ["July Sales or Value", "Sales", "Sales / Net Sales", "Net Sales"])
    v_profit = find_column(vertical_raw, ["July Profit", "Profit", "Net Profit"])
    v_period = find_column(vertical_raw, ["Reporting Period", "Period", "Month"])
    if not v_vertical or not v_profit:
        return pd.DataFrame([{
            "Check": "Vertical summary mapping", "Vertical": "All",
            "Summary value": None, "Detail value": None, "Difference": None,
            "Status": "Cannot check", "Explanation": "Required vertical/profit columns were not recognised."
        }])

    vdf = vertical_raw.copy()
    vdf["_vertical"] = vdf[v_vertical].astype(str).str.strip()
    vdf["_profit"] = vdf[v_profit].map(money_num)
    if v_sales: vdf["_sales"] = vdf[v_sales].map(money_num)
    if v_txn: vdf["_txn"] = vdf[v_txn].map(money_num)
    if v_period: vdf["_period"] = vdf[v_period].astype(str).str.strip()
    vdf = vdf[~vdf["_vertical"].str.casefold().isin(["total", "grand total", "nan", ""])]

    # Staff-vs-summary reconciliation by vertical and metric.
    if staff_raw is not None and not staff_raw.empty:
        s_vertical = find_column(staff_raw, ["Vertical", "Parent Vertical"])
        s_txn = find_column(staff_raw, ["Transaction Count", "Transactions"])
        s_sales = find_column(staff_raw, ["Sales / Net Sales", "July Sales or Value", "Sales", "Net Sales"])
        s_profit = find_column(staff_raw, ["Profit", "July Profit"])
        if s_vertical:
            sdf = staff_raw.copy()
            sdf["_vertical"] = sdf[s_vertical].astype(str).str.strip()
            for c, outc in [(s_txn, "_txn"), (s_sales, "_sales"), (s_profit, "_profit")]:
                if c: sdf[outc] = sdf[c].map(money_num)
            for vertical in sorted(set(vdf["_vertical"].dropna())):
                vrows = vdf[vdf["_vertical"].str.casefold() == vertical.casefold()]
                srows = sdf[sdf["_vertical"].str.casefold() == vertical.casefold()]
                if vrows.empty or srows.empty: 
                    continue
                for label, key in [("Transactions", "_txn"), ("Sales", "_sales"), ("Profit", "_profit")]:
                    if key not in vrows or key not in sdf:
                        continue
                    summary = vrows[key].sum(min_count=1)
                    detail = srows[key].sum(min_count=1)
                    if pd.isna(summary) or pd.isna(detail): continue
                    diff = detail - summary
                    tolerance = max(1.0, abs(summary) * 0.001)
                    checks.append({
                        "Check": f"Staff vs vertical {label}", "Vertical": vertical,
                        "Summary value": summary, "Detail value": detail, "Difference": diff,
                        "Status": "PASS" if abs(diff) <= tolerance else "REVIEW",
                        "Explanation": "Staff total minus vertical summary; review scope/definitions if non-zero."
                    })

    # Service-detail-vs-summary reconciliation (only compare when row scopes plausibly match).
    if service_raw is not None and not service_raw.empty:
        sv_parent = find_column(service_raw, ["Parent Vertical", "Vertical"])
        sv_profit = find_column(service_raw, ["July Profit", "Profit"])
        sv_sales = find_column(service_raw, ["July Sales or Value", "Sales", "Sales / Net Sales"])
        sv_txn = find_column(service_raw, ["Transaction Count", "Transactions"])
        if sv_parent:
            svdf = service_raw.copy()
            svdf["_vertical"] = svdf[sv_parent].astype(str).str.strip()
            for c, outc in [(sv_profit, "_profit"), (sv_sales, "_sales"), (sv_txn, "_txn")]:
                if c: svdf[outc] = svdf[c].map(money_num)
            for vertical in sorted(set(vdf["_vertical"].dropna())):
                vrows = vdf[vdf["_vertical"].str.casefold() == vertical.casefold()]
                srows = svdf[svdf["_vertical"].str.casefold() == vertical.casefold()]
                if vrows.empty or srows.empty: continue
                for label, key in [("Transactions", "_txn"), ("Sales", "_sales"), ("Profit", "_profit")]:
                    if key not in vrows or key not in svdf: continue
                    summary = vrows[key].sum(min_count=1)
                    detail = srows[key].sum(min_count=1)
                    if pd.isna(summary) or pd.isna(detail): continue
                    diff = detail - summary
                    tolerance = max(1.0, abs(summary) * 0.001)
                    checks.append({
                        "Check": f"Service detail vs vertical {label}", "Vertical": vertical,
                        "Summary value": summary, "Detail value": detail, "Difference": diff,
                        "Status": "PASS" if abs(diff) <= tolerance else "REVIEW",
                        "Explanation": "Service-detail sum minus vertical summary; check whether detail rows are complete and non-overlapping."
                    })

    # Profit margin formula validation.
    if v_sales and v_profit:
        for _, row in vdf.iterrows():
            sales, profit = row.get("_sales"), row.get("_profit")
            if pd.isna(sales) or pd.isna(profit) or sales == 0: continue
            margin_col = find_column(vertical_raw, ["Profit Margin", "Margin"])
            supplied = money_num(row[margin_col]) if margin_col else float("nan")
            if pd.notna(supplied):
                # Percent columns may be stored as either 0.068 or 6.8.
                supplied_pct = supplied * 100 if abs(supplied) <= 1 else supplied
                calculated_pct = profit / sales * 100
                diff_pp = supplied_pct - calculated_pct
                checks.append({
                    "Check": "Reported vs calculated margin", "Vertical": row["_vertical"],
                    "Summary value": supplied_pct, "Detail value": calculated_pct, "Difference": diff_pp,
                    "Status": "PASS" if abs(diff_pp) <= 0.15 else "REVIEW",
                    "Explanation": "Difference is in percentage points; formula = reported profit ÷ reported sales."
                })

    if not checks:
        checks.append({
            "Check": "Financial reconciliation", "Vertical": "All",
            "Summary value": None, "Detail value": None, "Difference": None,
            "Status": "Cannot check", "Explanation": "Not enough mapped columns or matching vertical names to compare."
        })
    return pd.DataFrame(checks)


def historical_analysis(vertical_raw):
    """Compute valid arithmetic comparisons from provided history fields; no unsupported time-series regression."""
    if vertical_raw is None or vertical_raw.empty:
        return pd.DataFrame(), pd.DataFrame()
    name_col = find_column(vertical_raw, ["Vertical", "Parent Vertical", "Business Vertical"])
    profit_col = find_column(vertical_raw, ["July Profit", "Profit", "Net Profit"])
    march_col = find_column(vertical_raw, ["March 2026 Profit"])
    ytd25_col = find_column(vertical_raw, ["YTD July 2025 Profit"])
    ytd26_col = find_column(vertical_raw, ["YTD July 2026 Profit"])
    period_col = find_column(vertical_raw, ["Reporting Period", "Period", "Month"])
    rows = []
    for _, r in vertical_raw.iterrows():
        name = str(r[name_col]).strip() if name_col else "Unknown"
        current = money_num(r[profit_col]) if profit_col else float("nan")
        march = money_num(r[march_col]) if march_col else float("nan")
        ytd25 = money_num(r[ytd25_col]) if ytd25_col else float("nan")
        ytd26 = money_num(r[ytd26_col]) if ytd26_col else float("nan")
        if pd.notna(march) and pd.notna(current):
            rows.append({"Vertical": name, "Comparison": "July 2026 vs March 2026", "Earlier profit": march,
                         "Later profit": current, "Absolute change": current-march,
                         "Change %": ((current/march)-1)*100 if march else float("nan")})
        if pd.notna(ytd25) and pd.notna(ytd26):
            rows.append({"Vertical": name, "Comparison": "YTD July 2026 vs YTD July 2025", "Earlier profit": ytd25,
                         "Later profit": ytd26, "Absolute change": ytd26-ytd25,
                         "Change %": ((ytd26/ytd25)-1)*100 if ytd25 else float("nan")})
    return pd.DataFrame(rows), pd.DataFrame()


# -------------------------- SIDEBAR --------------------------
with st.sidebar:
    st.markdown(
        f"<div style='font-size:26px;font-weight:800;letter-spacing:-.5px'>"
        f"SUN<span style='color:{GOLD}'>RAJ</span></div>",
        unsafe_allow_html=True,
    )
    st.markdown("<div style='font-size:10px;letter-spacing:2px;font-weight:700'>INTELLIGENCE</div>", unsafe_allow_html=True)
    st.divider()

    page = st.radio(
        "WORKSPACE",
        [
            "CEO Command Centre",
            "Ticketing Intelligence",
            "Holidays & Packages",
            "Visa Intelligence",
            "Employee Performance",
            "Financial Performance",
            "Financial Validation",
            "Customer & New Business",
            "Data Quality & Reconciliation",
        ],
        label_visibility="collapsed",
    )

    st.divider()
    st.markdown("**DATA WORKSPACE**")
    uploaded_file = st.file_uploader(
        "Upload Excel workbook",
        type=["xlsx", "xlsm"],
        help="Upload a copy of the SunRaj workbook. The current prototype reads it in memory and does not save it permanently.",
    )
    st.caption("Local prototype · Uploads are not stored in a database yet.")
    st.divider()
    st.markdown(
        "<div style='font-size:11px;color:#D8E1D6'>"
        "SUNRAJ TRAVELS<br>INTERNAL MANAGEMENT MIS</div>",
        unsafe_allow_html=True,
    )

# -------------------------- LOAD WORKBOOK --------------------------
book = {}
sheet_names = []
load_error = None
if uploaded_file is not None:
    try:
        book, sheet_names = get_source_data(uploaded_file)
    except Exception as exc:
        load_error = str(exc)

vertical_raw = read_sheet(book, ["Vertical_Performance", "Vertical Performance", "tblVerticalPerformance"])
service_raw = read_sheet(book, ["Service_Detail", "Service Detail", "tblServiceDetail"])
staff_raw = read_sheet(book, ["Staff_Performance", "Staff Performance", "tblStaffPerformance"])
customer_raw = read_sheet(book, ["Customer_Categories", "Customer Categories", "tblCustomerCategories"])
new_clients_raw = read_sheet(book, ["New_Clients", "New Clients", "tblNewClients"])
issues_raw = read_sheet(book, ["Data_Quality", "Data Quality", "tblDataQuality"])

verticals = normalise_vertical(vertical_raw)
services = normalise_service(service_raw)
staff = normalise_staff(staff_raw)
issues = normalise_issues(issues_raw)

is_uploaded = uploaded_file is not None and load_error is None
if load_error:
    st.error(f"Could not read the workbook: {load_error}")

# Clearly marked fallback data, never presented as verified uploaded data.
if verticals.empty and uploaded_file is None:
    verticals = pd.DataFrame({
        "Vertical": ["Ticketing", "Holidays", "Visa", "Other Income", "Service Charge"],
        "Transactions": [625, 62, 140, 19, 8],
        "Sales": [11149233, 2370614, 1327991, 16564, 55283],
        "Profit": [766507.41, 308593.16, 300386.22, 12671.97, 46850.00],
        "Profit Margin": [6.9, 13.0, 22.6, 76.5, 84.7],
    })

# -------------------------- PAGE HEADER --------------------------
header_left, header_right = st.columns([3, 1])
with header_left:
    st.markdown('<div class="brand-kicker">SUNRAJ TRAVELS</div>', unsafe_allow_html=True)
    st.markdown(f'<div class="main-title">{page}</div>', unsafe_allow_html=True)
    st.markdown('<div class="subtitle">Business Performance · Reporting Workspace</div>', unsafe_allow_html=True)
with header_right:
    st.markdown(
        f"<div style='text-align:right;padding-top:12px;color:{MUTED};font-size:12px'>"
        f"<b style='color:{FOREST}'>SUNRAJ MIS</b><br>"
        f"{'LIVE UPLOAD PREVIEW' if is_uploaded else ('UPLOAD ERROR' if uploaded_file is not None else 'DESIGN PREVIEW')}"
        f"</div>",
        unsafe_allow_html=True,
    )

if is_uploaded:
    st.markdown(
        f'<div class="notice">Workbook loaded in temporary session memory. '
        f'Detected {len(sheet_names)} sheet(s). Figures are shown only where recognised columns were mapped; '
        f'please verify the mapping and totals before making business decisions.</div>',
        unsafe_allow_html=True,
    )
elif uploaded_file is None:
    st.markdown(
        '<div class="notice">DESIGN PREVIEW — no workbook is loaded. '
        'Displayed sample figures are illustrative and must not be treated as verified current results. '
        'Upload the SunRaj Power BI Starter Data workbook in the sidebar to load source data.</div>',
        unsafe_allow_html=True,
    )
else:
    st.markdown(
        '<div class="notice">UPLOAD NOT VALIDATED — the workbook could not be mapped to usable vertical data. '
        'Do not use displayed figures for decisions. Review the import error and workbook sheet/column names.</div>',
        unsafe_allow_html=True,
    )

st.write("")

# -------------------------- SHARED METRICS --------------------------
sales_total = verticals["Sales"].sum(min_count=1) if not verticals.empty else 0
profit_total = verticals["Profit"].sum(min_count=1) if not verticals.empty else 0
txn_total = verticals["Transactions"].sum(min_count=1) if not verticals.empty and "Transactions" in verticals else pd.NA
margin_total = (profit_total / sales_total * 100) if pd.notna(sales_total) and sales_total else pd.NA

if not verticals.empty:
    vertical_options = ["All verticals"] + sorted(verticals["Vertical"].dropna().astype(str).unique().tolist())
else:
    vertical_options = ["All verticals"]

selected_vertical = "All verticals"
if page in ["Ticketing Intelligence", "Holidays & Packages", "Visa Intelligence", "Employee Performance"]:
    selected_vertical = st.selectbox("Filter by vertical", vertical_options, key=f"vertical_filter_{page}")
    if selected_vertical != "All verticals":
        filtered_verticals = verticals[verticals["Vertical"].astype(str) == selected_vertical].copy()
    else:
        filtered_verticals = verticals.copy()
else:
    filtered_verticals = verticals.copy()

# -------------------------- CEO COMMAND CENTRE --------------------------
if page == "CEO Command Centre":
    section("Executive snapshot", "A high-level view of sales, profitability and transaction activity.")
    c1, c2, c3, c4 = st.columns(4, gap="medium")
    with c1:
        kpi_card("Total sales", inr(sales_total), ORANGE, "Sum of mapped vertical rows")
    with c2:
        kpi_card("Total profit", inr(profit_total), GREEN, "Sum of mapped vertical rows")
    with c3:
        kpi_card("Transactions", number(txn_total), FOREST, "Source counts where available")
    with c4:
        kpi_card("Profit margin", pct(margin_total), GOLD, "Total profit ÷ total sales")

    st.write("")
    left, right = st.columns(2, gap="large")
    with left:
        section("Sales by business vertical")
        if not verticals.empty:
            chart_data = verticals.dropna(subset=["Sales"]).sort_values("Sales")
            fig = px.bar(chart_data, x="Sales", y="Vertical", orientation="h",
                         text="Sales", color_discrete_sequence=[ORANGE])
            fig.update_traces(texttemplate="₹%{x:,.0f}", textposition="outside", cliponaxis=False)
            fig.update_layout(showlegend=False, xaxis_title="", yaxis_title="")
            st.plotly_chart(chart_theme(fig, 360), width="stretch")
        else:
            st.info("Upload a workbook with a recognised vertical performance sheet.")
    with right:
        section("Profit by business vertical")
        if not verticals.empty:
            chart_data = verticals.dropna(subset=["Profit"]).sort_values("Profit")
            fig = px.bar(chart_data, x="Profit", y="Vertical", orientation="h",
                         text="Profit", color_discrete_sequence=[GREEN])
            fig.update_traces(texttemplate="₹%{x:,.0f}", textposition="outside", cliponaxis=False)
            fig.update_layout(showlegend=False, xaxis_title="", yaxis_title="")
            st.plotly_chart(chart_theme(fig, 360), width="stretch")
        else:
            st.info("No mapped profit data available.")

    section("Management intelligence", "Automated observations to help prioritise review — not a substitute for management judgement.")
    insights = rules_based_insights(verticals, issues)
    for title, body in insights:
        st.markdown(f'<div class="insight"><div class="insight-head">{title}</div><div class="insight-body">{body}</div></div>', unsafe_allow_html=True)

    section("Vertical performance table")
    if not verticals.empty:
        display = verticals.copy()
        if "Sales" in display: display["Sales"] = display["Sales"].map(inr)
        if "Profit" in display: display["Profit"] = display["Profit"].map(inr)
        if "Transactions" in display: display["Transactions"] = display["Transactions"].map(number)
        if "Profit Margin" in display: display["Profit Margin"] = display["Profit Margin"].map(pct)
        st.dataframe(display, width="stretch", hide_index=True)
    else:
        st.info("No vertical rows were mapped.")

# -------------------------- VERTICAL PAGES --------------------------
elif page in ["Ticketing Intelligence", "Holidays & Packages", "Visa Intelligence"]:
    target = {"Ticketing Intelligence": "ticket", "Holidays & Packages": "holiday", "Visa Intelligence": "visa"}[page]
    subset = filtered_verticals
    if selected_vertical == "All verticals":
        mask = subset["Vertical"].astype(str).str.casefold().str.contains(target, na=False)
        if mask.any():
            subset = subset[mask]
    section("Vertical overview", "Figures reflect the selected source rows; confirm the reporting period before comparing.")
    s = subset["Sales"].sum(min_count=1) if not subset.empty else 0
    p = subset["Profit"].sum(min_count=1) if not subset.empty else 0
    t = subset["Transactions"].sum(min_count=1) if not subset.empty and "Transactions" in subset else pd.NA
    m = p / s * 100 if pd.notna(s) and s else pd.NA
    a,b,c,d = st.columns(4)
    with a: kpi_card("Sales", inr(s), ORANGE)
    with b: kpi_card("Profit", inr(p), GREEN)
    with c: kpi_card("Transactions", number(t), FOREST)
    with d: kpi_card("Profit margin", pct(m), GOLD)
    st.write("")
    if services.empty:
        st.info("Service-level breakdown will appear when the workbook's Service_Detail sheet is mapped.")
    else:
        service_subset = services.copy()
        if "Vertical" in service_subset and selected_vertical != "All verticals":
            service_subset = service_subset[service_subset["Vertical"].astype(str) == selected_vertical]
        elif "Vertical" in service_subset and selected_vertical == "All verticals":
            mask = service_subset["Vertical"].astype(str).str.casefold().str.contains(target, na=False)
            if mask.any(): service_subset = service_subset[mask]
        section("Service-level performance")
        st.dataframe(service_subset, width="stretch", hide_index=True)
        if "Profit" in service_subset and "Service Category" in service_subset:
            fig = px.bar(service_subset.sort_values("Profit"), x="Profit", y="Service Category",
                         orientation="h", color_discrete_sequence=[ORANGE])
            st.plotly_chart(chart_theme(fig), width="stretch")

# -------------------------- STAFF --------------------------
elif page == "Employee Performance":
    section("Employee performance", "Use this view to identify patterns for review, not as an automatic staff ranking.")
    if staff.empty:
        st.info("The Staff_Performance sheet wasn't mapped. Check that it contains Employee, Vertical, Transaction Count, Sales / Net Sales and Profit columns.")
    else:
        if selected_vertical != "All verticals" and "Vertical" in staff:
            staff_view = staff[staff["Vertical"].astype(str) == selected_vertical].copy()
        else:
            staff_view = staff.copy()
        cols = st.columns(3)
        if "Sales" in staff_view:
            cols[0].metric("Reported staff sales", inr(staff_view["Sales"].sum()))
        if "Profit" in staff_view:
            cols[1].metric("Reported staff profit", inr(staff_view["Profit"].sum()))
        if "Employee" in staff_view:
            cols[2].metric("Employees listed", number(staff_view["Employee"].nunique()))
        st.dataframe(staff_view, width="stretch", hide_index=True)
        if {"Employee", "Profit"}.issubset(staff_view.columns):
            fig = px.bar(staff_view.sort_values("Profit"), x="Profit", y="Employee",
                         orientation="h", color_discrete_sequence=[GREEN])
            st.plotly_chart(chart_theme(fig, max(350, 32 * len(staff_view))), width="stretch")
        if "Reconciliation Status" in staff_view:
            st.caption("Review reconciliation status before interpreting differences between staff totals and vertical totals.")

# -------------------------- FINANCE --------------------------
elif page == "Financial Performance":
    section("Financial performance", "Management-grade analysis starts with transparent formulas, comparable periods and reconciled source data.")
    a,b,c = st.columns(3)
    with a: kpi_card("Reported sales", inr(sales_total), ORANGE)
    with b: kpi_card("Reported profit", inr(profit_total), GREEN)
    with c: kpi_card("Overall margin", pct(margin_total), GOLD)

    history, _ = historical_analysis(vertical_raw)
    if not history.empty:
        section("Profit trend & variance analysis", "These comparisons use the historical fields supplied in the workbook; they are not a monthly time series.")
        h = history.copy()
        h["Earlier profit"] = h["Earlier profit"].map(inr)
        h["Later profit"] = h["Later profit"].map(inr)
        h["Absolute change"] = h["Absolute change"].map(inr)
        h["Change %"] = h["Change %"].map(pct)
        st.dataframe(h, width="stretch", hide_index=True)
        rawhist, _ = historical_analysis(vertical_raw)
        chartable = rawhist.dropna(subset=["Absolute change"])
        if not chartable.empty:
            fig = px.bar(chartable, x="Vertical", y="Absolute change", color="Comparison",
                         barmode="group", color_discrete_sequence=[ORANGE, GREEN],
                         hover_data=["Earlier profit", "Later profit", "Change %"])
            fig.update_layout(xaxis_title="", yaxis_title="Profit change (₹)")
            st.plotly_chart(chart_theme(fig, 390), width="stretch")
    else:
        st.info("No recognised historical profit fields were found. Add comparable monthly periods before calculating trend models.")

    section("Analytical methods available now vs later")
    st.markdown(
        "- **Available now:** absolute and percentage variance, profit margin, vertical contribution, source-vs-detail reconciliation and rule-based exception flags.\n"
        "- **Next analytical layer:** rolling averages, month-on-month and year-on-year growth, contribution analysis, margin decomposition and seasonality checks.\n"
        "- **Regression / forecasting:** we will enable this only after loading multiple comparable periods (ideally 12–24+ monthly observations per vertical). A single July snapshot plus March/YTD comparison columns is not enough to fit a defensible time-series model."
    )
    st.markdown('<div class="notice">A forecast without sufficient comparable history creates false confidence. This prototype reports what the source supports and flags what needs more data.</div>', unsafe_allow_html=True)

elif page == "Financial Validation":
    section("Financial validation & reconciliation", "A control room for differences between vertical summaries, staff detail, service detail and reported margins.")
    if not is_uploaded:
        st.warning("Upload the source workbook first. Validation is disabled for the illustrative design preview.")
    else:
        checks_df = financial_validation(vertical_raw, service_raw, staff_raw)
        total_checks = len(checks_df)
        pass_count = int((checks_df["Status"] == "PASS").sum()) if total_checks else 0
        review_count = int((checks_df["Status"] == "REVIEW").sum()) if total_checks else 0
        cannot_count = int((checks_df["Status"] == "Cannot check").sum()) if total_checks else 0
        c1, c2, c3 = st.columns(3)
        with c1: kpi_card("Checks passed", number(pass_count), GREEN, "Within configured tolerance")
        with c2: kpi_card("Needs review", number(review_count), ORANGE, "Differences beyond tolerance")
        with c3: kpi_card("Cannot check", number(cannot_count), GOLD, "Missing / unmapped fields")
        st.caption("PASS tolerances: monetary/count differences up to max(₹1 or 0.1% of summary); margin differences up to 0.15 percentage points. These are screening tolerances, not accounting policy.")
        view = checks_df.copy()
        for col in ["Summary value", "Detail value", "Difference"]:
            if col in view:
                view[col] = view.apply(lambda r: pct(r[col]) if "margin" in str(r["Check"]).casefold() else (inr(r[col], 2) if pd.notna(r[col]) and "profit" in str(r["Check"]).casefold() or pd.notna(r[col]) and "sales" in str(r["Check"]).casefold() else (number(r[col]) if pd.notna(r[col]) else "—")), axis=1)
        st.dataframe(view, width="stretch", hide_index=True)
        csv = checks_df.to_csv(index=False).encode("utf-8-sig")
        st.download_button("Download reconciliation results (CSV)", csv, file_name="sunraj_financial_validation.csv", mime="text/csv")
        section("Source workbook integrity")
        st.write(f"**Workbook sheets detected:** {', '.join(sheet_names)}")
        st.write(f"**Vertical summary rows mapped:** {len(verticals)} · **Staff rows mapped:** {len(staff)} · **Service detail rows mapped:** {len(services)}")
        st.markdown('<div class="notice">A flagged difference is not automatically an error. It can indicate a missing row, duplicate, different reporting scope, gross-vs-net treatment or a source-definition mismatch. Resolve the reason before changing source figures.</div>', unsafe_allow_html=True)

# -------------------------- CUSTOMERS --------------------------
elif page == "Customer & New Business":
    section("Customer and new business", "Customer fields are shown as supplied; blanks are not assumed to mean zero.")
    found = False
    for title, frame in [("Customer categories", customer_raw), ("New clients", new_clients_raw)]:
        if frame is not None and not frame.empty:
            found = True
            section(title)
            st.dataframe(frame, width="stretch", hide_index=True)
    if not found:
        st.info("No recognised Customer_Categories or New_Clients sheets found.")

    with st.expander("Automated Outbound Marketing Campaigns", expanded=False):
        st.write(
            "Send pending customers through the configured Make.com workflow. "
            "A customer is marked Sent only after Make returns a final `sent` or `delivered` "
            "confirmation with the matching operation key and delivery ID."
        )
        template_key = st.selectbox(
            "Personalization template",
            options=list(EMAIL_TEMPLATES),
            format_func=lambda key: key.replace("_", " ").title(),
            key="outbound_template_key",
        )
        with st.expander("Webhook setup", expanded=False):
            st.markdown(
                "Set `MAKE_OUTBOUND_WEBHOOK_URL` in Streamlit secrets or as an "
                "environment variable, and set `MAKE_OUTBOUND_WEBHOOK_API_KEY` in the same "
                "secure configuration. Configure the Make scenario to return "
                "its final response after processing the email. A queued or provider-accepted "
                "response keeps the customer Pending and is not automatically resent."
            )
            st.code(
                'MAKE_OUTBOUND_WEBHOOK_URL = "https://hook.eu1.make.com/your-webhook-id"',
                language="toml",
            )
            st.caption(
                "For Streamlit secrets, save this in `.streamlit/secrets.toml`. "
                "The file is git-ignored; never commit or share the webhook URL."
            )

        uploaded_customers = st.file_uploader(
            "Import customer spreadsheet (CSV or XLSX)",
            type=["csv", "xlsx"],
            key="outbound_customer_upload",
        )
        if uploaded_customers and st.button(
            "Import customers as Pending", key="import_outbound_customers_btn"
        ):
            try:
                if uploaded_customers.name.lower().endswith(".csv"):
                    imported_df = pd.read_csv(uploaded_customers)
                else:
                    imported_df = pd.read_excel(uploaded_customers)
                imported_df.columns = [
                    str(column).strip().lower() for column in imported_df.columns
                ]
                required_columns = (
                    "name",
                    "email",
                    "preferred_destination",
                    "last_booking_date",
                    "loyalty_tier",
                    "interests",
                )
                missing_columns = set(required_columns).difference(imported_df.columns)
                if missing_columns:
                    raise ValueError(
                        "Spreadsheet is missing columns: "
                        + ", ".join(sorted(missing_columns))
                    )
                records = []
                for row_number, row in enumerate(
                    imported_df[list(required_columns)].fillna("").to_dict("records"),
                    start=2,
                ):
                    record = {key: str(value).strip() for key, value in row.items()}
                    if not record["name"] or not record["email"]:
                        raise ValueError(
                            f"Spreadsheet row {row_number} needs both name and email."
                        )
                    records.append(record)
                inserted, skipped = import_customers(records)
            except (ValueError, UnicodeDecodeError, ImportError) as exc:
                st.error(f"Could not import spreadsheet: {exc}")
            else:
                st.success(
                    f"Imported {inserted} customer(s) as Pending; "
                    f"skipped {skipped} duplicate(s)."
                )

        try:
            customer_conn = sqlite3.connect(DB_PATH)
            try:
                df_customers = pd.read_sql_query(
                    "SELECT * FROM existing_customers", customer_conn
                )
            finally:
                customer_conn.close()
        except sqlite3.OperationalError:
            df_customers = pd.DataFrame()

        if df_customers.empty:
            st.info("Import a customer spreadsheet to create a campaign audience.")
        else:
            if st.button(
                "Launch Campaign for Pending Customers", key="launch_outbound_btn"
            ):
                with st.spinner("Sending campaign requests through Make.com..."):
                    try:
                        result = trigger_outbound_campaign(
                            webhook_url=campaign_webhook_url(),
                            webhook_api_key=campaign_secure_setting("MAKE_OUTBOUND_WEBHOOK_API_KEY"),
                            template_key=template_key,
                        )
                    except CampaignConfigurationError as exc:
                        st.error(str(exc))
                    except Exception as exc:
                        st.error(
                            f"Campaign could not be completed "
                            f"({type(exc).__name__}): {exc}"
                        )
                    else:
                        if result.processed == 0:
                            st.warning("No pending customers found to process.")
                        else:
                            st.info(
                                f"Processed {result.processed} customer(s): "
                                f"{result.sent} final send confirmation(s), "
                                f"{result.delivered} delivery-confirmed, "
                                f"{result.awaiting_confirmation} awaiting final confirmation, "
                                f"{result.processing} already processing, "
                                f"{result.failed} failed."
                            )
                            for notice in result.notices:
                                st.warning(notice)
                            for error in result.errors:
                                st.error(error)

                customer_conn = sqlite3.connect(DB_PATH)
                try:
                    df_customers = pd.read_sql_query(
                        "SELECT * FROM existing_customers", customer_conn
                    )
                finally:
                    customer_conn.close()

            st.dataframe(df_customers, width="stretch", hide_index=True)

# -------------------------- DATA QUALITY --------------------------
elif page == "Data Quality & Reconciliation":
    section("Data quality control", "Use this page to review exceptions before trusting or distributing a report.")
    st.info("For numeric cross-checks between staff, verticals, service details and margins, open **Financial Validation** in the sidebar.")
    if issues.empty:
        st.info("No recognised Data_Quality sheet found. Upload the starter workbook or map the corresponding sheet.")
    else:
        status_col = find_column(issues, ["Status"])
        severity_col = find_column(issues, ["Severity"])
        c1, c2, c3 = st.columns(3)
        with c1: kpi_card("Issues listed", number(len(issues)), ORANGE)
        if status_col:
            done = issues[status_col].astype(str).str.casefold().isin({"resolved", "closed", "complete", "completed"})
            with c2: kpi_card("Open / unresolved", number((~done).sum()), GOLD)
        if severity_col:
            high = issues[severity_col].astype(str).str.casefold().isin({"high", "critical", "severe"})
            with c3: kpi_card("High / critical", number(high.sum()), GREEN)
        st.dataframe(issues, width="stretch", hide_index=True)
        st.download_button("Download data-quality issues as CSV", issues.to_csv(index=False).encode("utf-8-sig"),
                           file_name="sunraj_data_quality_issues.csv", mime="text/csv")

# -------------------------- FOOTER --------------------------
st.divider()
st.markdown(
    f"<div style='display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;"
    f"color:{MUTED};font-size:11px'>"
    f"<span>SunRaj Intelligence · Local prototype</span>"
    f"<span>Brand system: {FOREST} · {ORANGE} · {GREEN} · {GOLD}</span>"
    f"</div>",
    unsafe_allow_html=True,
)
