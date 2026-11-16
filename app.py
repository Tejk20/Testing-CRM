import io
import os
import re
import sqlite3
import hashlib
from pathlib import Path
from typing import Optional

import pandas as pd
import plotly.express as px
import streamlit as st

from engine.comparison_engine import analytics_readiness, monthly_series, period_comparison
from engine.dataset import UNDATED, dashboard_frames, merge_files, standardize_file
from engine.reconciliation import run_checks

from engine.email_templates import EMAIL_TEMPLATES
from outbound_campaign import (
    DB_PATH,
    CampaignConfigurationError,
    import_customers,
    trigger_outbound_campaign,
)


def campaign_webhook_url() -> str | None:
    webhook_url = os.getenv("MAKE_OUTBOUND_WEBHOOK_URL")
    secrets_path = Path(__file__).resolve().parent / ".streamlit" / "secrets.toml"
    if secrets_path.is_file():
        webhook_url = webhook_url or st.secrets.get("MAKE_OUTBOUND_WEBHOOK_URL")
    return webhook_url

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
    [data-testid="stSidebar"] [data-baseweb="select"] > div {{
        background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.25);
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


@st.cache_data(show_spinner="Reading workbook…", max_entries=32)
def standardize_cached(file_name: str, file_hash: str, _content: bytes):
    """Parsed once per file content; `_content` is excluded from the cache key."""
    return standardize_file(file_name, _content)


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
            "Data Intake",
        ],
        label_visibility="collapsed",
    )

    st.divider()
    st.markdown("**DATA WORKSPACE**")
    uploaded_files = st.file_uploader(
        "Upload Excel workbooks",
        type=["xlsx", "xlsm", "csv"],
        accept_multiple_files=True,
        help="Upload one or more workbooks. Data is rebuilt from the files currently uploaded; "
             "removing a file removes its rows. Nothing is stored.",
    )
    st.caption("Local prototype · Uploads are not stored in a database yet.")
    st.divider()
    st.markdown(
        "<div style='font-size:11px;color:#D8E1D6'>"
        "SUNRAJ TRAVELS<br>INTERNAL MANAGEMENT MIS</div>",
        unsafe_allow_html=True,
    )

# -------------------------- LOAD WORKBOOKS --------------------------
uploaded_files = uploaded_files or []
file_results = []
for f in uploaded_files:
    content = f.getvalue()
    file_results.append(standardize_cached(f.name, hashlib.sha256(content).hexdigest(), content))
ds = merge_files(file_results)          # cheap; removing a file simply drops its rows

with st.sidebar:
    selected_period = (st.selectbox("REPORTING PERIOD", ds.period_options)
                       if ds.period_options else None)

frames = dashboard_frames(ds, selected_period)
verticals, services, staff, issues = (frames[k] for k in ("verticals", "services", "staff", "issues"))
customer_raw, new_clients_raw = frames["customer_raw"], frames["new_clients_raw"]
sheet_names = ds.sheet_names
uploaded_file = uploaded_files[0] if uploaded_files else None      # [] becomes None, so placeholder logic works
load_error = ("; ".join(r.error for r in file_results)
              if file_results and all(r.error for r in file_results) else None)

is_uploaded = uploaded_file is not None and load_error is None
if load_error:
    st.error(f"Could not read the workbook(s): {load_error}")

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
        f'<div class="notice">Loaded {len(uploaded_files)} file(s) · {len(sheet_names)} sheet(s) in temporary session memory. '
        f'Showing period: <b>{selected_period or "none detected"}</b>. '
        f'{len(ds.notices)} data notice(s) — see <b>Data Intake</b>. '
        f'Please verify the mapping and totals before making business decisions.</div>',
        unsafe_allow_html=True,
    )
elif uploaded_file is None:
    st.markdown(
        '<div class="notice">DESIGN PREVIEW — no workbook is loaded. '
        'Displayed sample figures are illustrative and must not be treated as verified current results. '
        'Upload one or more SunRaj workbooks in the sidebar to load source data.</div>',
        unsafe_allow_html=True,
    )
else:
    st.markdown(
        '<div class="notice">UPLOAD NOT VALIDATED — the workbook could not be read. '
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
    a, b, c, d = st.columns(4)
    with a: kpi_card("Sales", inr(s), ORANGE)
    with b: kpi_card("Profit", inr(p), GREEN)
    with c: kpi_card("Transactions", number(t), FOREST)
    with d: kpi_card("Profit margin", pct(m), GOLD)
    st.write("")
    if services.empty:
        st.info("Service-level breakdown will appear when a Service_Detail sheet is loaded for the selected period.")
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
        st.info("No staff rows for the selected period. Check that a Staff_Performance sheet with Employee, Vertical, Transaction Count, Sales / Net Sales and Profit columns is loaded.")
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
    a, b, c = st.columns(3)
    with a: kpi_card("Reported sales", inr(sales_total), ORANGE)
    with b: kpi_card("Reported profit", inr(profit_total), GREEN)
    with c: kpi_card("Overall margin", pct(margin_total), GOLD)

    as_of = selected_period if selected_period != UNDATED else None
    history, history_notes = period_comparison(ds.tables["vertical"], as_of)
    if not history.empty:
        section("Profit trend & variance analysis", "Month-on-month and year-on-year comparisons from the loaded periods. Nothing is interpolated.")
        h = history.copy()
        h["Earlier profit"] = h["Earlier profit"].map(inr)
        h["Later profit"] = h["Later profit"].map(inr)
        h["Absolute change"] = h["Absolute change"].map(inr)
        h["Change %"] = h["Change %"].map(pct)
        st.dataframe(h, width="stretch", hide_index=True)
        chartable = history.dropna(subset=["Absolute change"])
        if not chartable.empty:
            fig = px.bar(chartable, x="Vertical", y="Absolute change", color="Comparison",
                         barmode="group", color_discrete_sequence=[ORANGE, GREEN],
                         hover_data=["Earlier profit", "Later profit", "Change %"])
            fig.update_layout(xaxis_title="", yaxis_title="Profit change (₹)")
            st.plotly_chart(chart_theme(fig, 390), width="stretch")
    else:
        st.info("No comparable periods loaded. Upload files covering consecutive months to see MoM and YoY changes.")
    for note in history_notes:
        st.caption(note)

    series = monthly_series(ds.tables["vertical"])
    if not series.empty:
        section("Monthly trend", "Sales by vertical across every loaded period.")
        fig = px.line(series, x="period", y="sales", color="vertical", markers=True,
                      color_discrete_sequence=[ORANGE, GREEN, FOREST, GOLD, MUTED])
        fig.update_layout(xaxis_title="", yaxis_title="Sales (₹)")
        st.plotly_chart(chart_theme(fig, 380), width="stretch")
    ready = analytics_readiness(ds.periods)
    st.caption(f"{ready['periods']} period(s) loaded · longest contiguous run {ready['longest_contiguous']} · "
               f"Layer 2 {'ready' if ready['layer2'] else 'needs 2+ contiguous months'} · "
               f"Layer 3 {'ready' if ready['layer3'] else 'needs 12+ contiguous months'}"
               + (f" · missing: {', '.join(ready['gaps'])}" if ready["gaps"] else ""))

    section("Analytical methods available now vs later")
    st.markdown(
        "- **Available now:** absolute and percentage variance, profit margin, vertical contribution, source-vs-detail reconciliation, month-on-month and year-on-year comparison, and rule-based exception flags.\n"
        "- **Next analytical layer:** rolling averages, contribution analysis, margin decomposition and seasonality checks.\n"
        "- **Regression / forecasting:** enabled only with 12+ contiguous monthly observations per vertical. Gaps in the history block it; nothing is interpolated."
    )
    st.markdown('<div class="notice">A forecast without sufficient comparable history creates false confidence. This prototype reports what the source supports and flags what needs more data.</div>', unsafe_allow_html=True)

elif page == "Financial Validation":
    section("Financial validation & reconciliation", "A control room for differences between vertical summaries, staff detail, service detail and reported margins.")
    if not is_uploaded:
        st.warning("Upload the source workbook(s) first. Validation is disabled for the illustrative design preview.")
    else:
        checks_df = run_checks(ds, selected_period)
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
        st.write(f"**Sheets detected:** {', '.join(sheet_names)}")
        st.write(f"**Vertical summary rows mapped:** {len(verticals)} · **Staff rows mapped:** {len(staff)} · **Service detail rows mapped:** {len(services)} (selected period)")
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
            "A customer is marked Sent only when Make returns a matching delivery confirmation."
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
                "environment variable. Configure the Make scenario to return "
                "its final response after processing the email."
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
                                f"{result.sent} confirmed by Make, "
                                f"{result.failed} failed."
                            )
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
        st.info("No data-quality records for the selected period. Upload a workbook with a Data_Quality sheet or pick another period.")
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

# -------------------------- DATA INTAKE --------------------------
elif page == "Data Intake":
    section("Files", "Rebuilt from the files currently uploaded. Remove a file and its rows disappear.")
    if not uploaded_files:
        st.info("Upload one or more workbooks in the sidebar.")
    else:
        st.dataframe(ds.file_status(), width="stretch", hide_index=True)
        if ds.notices:
            section("Notices", "Replaced uploads, period problems, unit warnings and unsupported columns.")
            for n in ds.notices:
                st.markdown(f"- {n}")
        section("Column mapping", "How each source column was recognised, with confidence.")
        st.dataframe(ds.mapping_report(), width="stretch", hide_index=True)
        log = [{"File": s.file, "Sheet": s.sheet, "Cleaning action": a} for s in ds.sources for a in s.actions]
        if log:
            section("Cleaning log")
            st.dataframe(pd.DataFrame(log), width="stretch", hide_index=True)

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