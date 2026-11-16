"""Canonical schema: the contract between raw files and the rest of the app.

Each report type declares its fields (name, tier, dtype, aliases), its row key and
which sheet names it answers to. Aliases are config, not logic: supporting a new
report layout should only need an edit here. Field names are period-agnostic;
period is a column, never part of a name.

Tiers: required (output blocked without it) | optional (degrades gracefully) |
derivable (computed from other fields when not reported, with provenance).
"""
from __future__ import annotations

import re
from dataclasses import dataclass, replace
from functools import cached_property
from typing import Optional


def norm(text) -> str:
    """Casefold, strip punctuation/percent/currency, collapse spaces."""
    return re.sub(r"[^a-z0-9]+", " ", str(text).casefold()).strip()


def sheet_key(name) -> str:
    k = norm(name).replace(" ", "")
    return k[3:] if k.startswith("tbl") else k


@dataclass(frozen=True)
class Field:
    name: str
    tier: str            # required | optional | derivable
    dtype: str           # text | number | percent | date | period
    aliases: tuple = ()


@dataclass(frozen=True)
class ReportSchema:
    name: str
    sheet_aliases: tuple
    fields: tuple
    key: tuple = ()               # row identity (period is always added)
    entities: tuple = ()          # label fields checked for total rows
    primary: Optional[str] = None  # label field that must be present on a data row
    passthrough: bool = False     # keep unmapped columns as-is
    name_only: bool = False       # cannot be recognised from headers alone

    @property
    def required(self) -> tuple:
        return tuple(f for f in self.fields if f.tier == "required")

    @cached_property
    def sheet_keys(self) -> frozenset:
        return frozenset(sheet_key(a) for a in self.sheet_aliases)

    @cached_property
    def alias_index(self) -> dict:
        idx: dict = {}
        for f in self.fields:
            for a in (f.name.replace("_", " "),) + tuple(f.aliases):
                idx.setdefault(norm(a), f.name)
        return idx

    def field(self, name: str) -> Field:
        return next(f for f in self.fields if f.name == name)


def _f(name, tier, dtype, *aliases) -> Field:
    return Field(name, tier, dtype, aliases)


PERIOD = _f("period", "optional", "period", "reporting period", "period", "month", "reporting month")
VERTICAL = _f("vertical", "required", "text", "vertical", "parent vertical", "business vertical",
              "particulars", "business line", "department")
SERVICE = _f("service_category", "required", "text", "service category", "service", "category",
             "service type", "product")
EMPLOYEE = _f("employee", "required", "text", "employee", "staff", "staff name", "name",
              "employee name", "salesperson")
TXN = _f("transactions", "optional", "number", "transaction count", "transactions", "count",
         "no of transactions", "number of transactions", "txn count", "txns")
SALES = _f("sales", "required", "number", "sales", "net sales", "sales net sales", "sales or value",
           "sales value", "total sales", "revenue", "turnover", "line item sales")
PROFIT = _f("profit", "required", "number", "profit", "net profit", "total profit", "line item profit")
MARGIN = _f("profit_margin", "derivable", "percent", "profit margin", "margin", "margin pct", "profit pct")
STATUS = _f("reconciliation_status", "optional", "text", "reconciliation status", "status")

_opt = lambda fld: replace(fld, tier="optional")  # noqa: E731

SCHEMAS: dict[str, ReportSchema] = {
    "vertical": ReportSchema(
        "vertical",
        ("vertical performance", "vertical summary", "starter", "starter data", "historical financials",
         "historical", "monthly financials", "vertical history"),
        (PERIOD, VERTICAL, TXN, SALES, PROFIT, MARGIN),
        key=("vertical",), entities=("vertical",), primary="vertical"),
    "service": ReportSchema(
        "service",
        ("service detail", "service performance", "service breakdown", "service history"),
        (PERIOD, VERTICAL, SERVICE, TXN, _opt(SALES), _opt(PROFIT), MARGIN),
        key=("vertical", "service_category"), entities=("vertical", "service_category"),
        primary="service_category"),
    "staff": ReportSchema(
        "staff",
        ("staff performance", "employee performance", "staff detail", "staff history", "staff"),
        (PERIOD, EMPLOYEE, VERTICAL, TXN, _opt(SALES), _opt(PROFIT), MARGIN, STATUS),
        key=("employee", "vertical"), entities=("employee", "vertical"), primary="employee"),
    "customer": ReportSchema(
        "customer",
        ("customer categories", "customer category", "customers"),
        (PERIOD,
         _f("customer_id", "optional", "text", "customer id", "customer", "client id", "customer code", "cust id"),
         _f("category", "optional", "text", "category", "customer category"),
         _f("client_type", "optional", "text", "client type", "type"),
         _f("acquisition_date", "optional", "date", "acquisition date", "date acquired", "onboarding date")),
        passthrough=True, name_only=True),
    "new_clients": ReportSchema(
        "new_clients",
        ("new clients", "new client", "new business"),
        (PERIOD,
         _f("customer_id", "optional", "text", "customer id", "customer", "client id", "customer code", "cust id"),
         _f("category", "optional", "text", "category", "customer category"),
         _f("client_type", "optional", "text", "client type", "type"),
         _f("acquisition_date", "optional", "date", "acquisition date", "date acquired", "onboarding date")),
        passthrough=True, name_only=True),
    "quality": ReportSchema(
        "quality",
        ("data quality", "data quality issues", "exceptions", "dq log"),
        (PERIOD,
         _f("exception_id", "required", "text", "exception id", "issue id", "id"),
         _f("rule_name", "optional", "text", "rule name", "rule", "check name"),
         _f("severity", "optional", "text", "severity", "priority"),
         _f("status", "optional", "text", "status", "resolution status"),
         _f("flagged_row", "optional", "text", "flagged row", "row", "source row", "row ref")),
        passthrough=True),
}

# Vertical master list: canonical name -> accepted spellings. TODO(backend): move to a managed table.
VERTICAL_ALIASES = {
    "Ticketing": ["ticketing", "air ticketing", "ticket", "tickets", "air tickets", "airline ticketing"],
    "Holidays": ["holidays", "holiday", "holidays packages", "holiday packages", "packages", "tours"],
    "Visa": ["visa", "visas", "visa services", "visa service", "visa processing"],
    "Other Income": ["other income", "other incomes", "others", "misc income"],
    "Service Charge": ["service charge", "service charges"],
}
KNOWN_VERTICALS = tuple(VERTICAL_ALIASES)
_VERT_INDEX = {norm(a): canon for canon, al in VERTICAL_ALIASES.items() for a in al + [canon]}


def canonical_vertical(value) -> str:
    """Map a spelling to its canonical vertical; unknown names are kept (stripped), never guessed."""
    return _VERT_INDEX.get(norm(value), re.sub(r"\s+", " ", str(value).strip()))
