import tempfile
import unittest
import warnings

import numpy as np

from engine import periods as P
from engine.comparison_engine import analytics_readiness, period_comparison
from engine.dataset import UNDATED, build_dataset, dashboard_frames
from engine.reconciliation import run_checks
from engine.standardization import to_number
from scripts.seed_data import generate

warnings.filterwarnings("ignore")


class TestPeriodParsing(unittest.TestCase):
    CASES = {
        "October 2026": "2026-10", "Oct 2026": "2026-10", "Oct-26": "2026-10", "Oct'26": "2026-10",
        "October, 2026": "2026-10", "2026-10": "2026-10", "10/2026": "2026-10", "SunRaj_MIS_Oct2026": "2026-10",
        "SALES REPORT – SEPTEMBER 2026": "2026-09", "Sept 2026": "2026-09",
        "FY 2026-27": None, "July": None, "Margin": None, "Marketing 2026": None, "2026-27": None,
    }

    def test_find_period(self):
        for text, want in self.CASES.items():
            hit = P.find_period(text)
            self.assertEqual(hit.key if hit else None, want, text)

    def test_cell_values(self):
        import datetime
        self.assertEqual(P.parse_period_value(datetime.datetime(2026, 3, 1)), "2026-03")
        self.assertEqual(P.parse_period_value("15/03/2026"), "2026-03")       # day first
        self.assertEqual(P.parse_period_value(46296), "2026-10")              # Excel serial
        self.assertIsNone(P.parse_period_value("n/a"))

    def test_four_states(self):
        full = P.scan_text("Report_Oct2026", "file name")
        self.assertEqual(P.resolve(full).state, "FOUND")
        self.assertEqual(P.resolve(full + P.scan_text("Sep 2026", "x")).state, "CONFLICT")
        self.assertEqual(P.resolve(P.scan_text("FY 2026-27", "A1")).state, "UNPARSED")
        self.assertEqual(P.resolve(P.scan_text("Sales", "x")).state, "ABSENT")
        # a file name naming a different month contradicts the title
        title = [P.PeriodCandidate("Oct 2026", "2026-10", 10, "full", "A2")]
        self.assertEqual(P.resolve(title + P.scan_text("Sales_September", "file name")).state, "CONFLICT")


class TestNumbers(unittest.TestCase):
    def test_to_number(self):
        for raw, want in {"₹1,20,000": 120000, "(1,234)": -1234, "12%": 12, "Rs. 500": 500, 7: 7}.items():
            self.assertEqual(to_number(raw), want, raw)
        for raw in (None, "", "-", "n/a", "abc", True):
            self.assertTrue(np.isnan(to_number(raw)), raw)


class TestEndToEnd(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as d:
            paths = generate(d)
            cls.ds = build_dataset([(p.name, p.read_bytes()) for p in paths])

    def test_history_is_complete(self):
        self.assertEqual(len(self.ds.periods), 24)
        self.assertTrue(analytics_readiness(self.ds.periods)["layer3"])
        self.assertTrue(self.ds.has_undated)                       # the edge-case file stays loaded, undated

    def test_cleaning(self):
        staff = self.ds.tables["staff"]
        oct_ = staff[staff["period"] == "2026-10"]
        self.assertEqual(len(oct_), 12)                            # duplicate row dropped
        self.assertFalse(oct_["vertical"].isna().any())            # merged-cell labels filled
        v = self.ds.tables["vertical"]
        self.assertFalse(v["vertical"].str.contains("otal").any())  # total rows gone
        self.assertEqual(set(v[v["period"] == "2026-09"]["vertical"]),      # alt names mapped to master list
                         {"Ticketing", "Holidays", "Visa", "Other Income", "Service Charge"})

    def test_nulls_stay_null(self):
        s = self.ds.tables["service"]
        self.assertTrue(s[s["period"] == "2026-10"]["transactions"].isna().any())

    def test_planted_issues_found(self):
        c = run_checks(self.ds)
        bad = c[c["Status"] == "REVIEW"]
        def hit(period, check, vertical):
            return ((bad["Period"] == period) & (bad["Check"] == check) & (bad["Vertical"] == vertical)).any()
        self.assertTrue(hit("2026-10", "Staff vs vertical Sales", "Visa"))
        self.assertTrue(hit("2026-10", "Service detail vs vertical Sales", "Holidays"))
        self.assertTrue(hit("2026-10", "Reported vs calculated margin", "Ticketing"))
        self.assertTrue(hit("2025-06", "Staff vs vertical Sales", "Holidays"))
        self.assertTrue(bad[bad["Check"].str.contains(" vs ")]["Source"].str.contains("rows").all())   # exact source rows

    def test_september_comparison_column_never_overrides(self):
        v = self.ds.tables["vertical"]
        sep = v[v["period"] == "2026-09"]
        self.assertTrue(sep["sales"].notna().all())                # full Sep rows, not profit-only column

    def test_dashboard_frames_and_comparison(self):
        f = dashboard_frames(self.ds, "2026-10")
        self.assertEqual(list(f["verticals"].columns), ["Vertical", "Transactions", "Sales", "Profit", "Profit Margin"])
        hist, notes = period_comparison(self.ds.tables["vertical"], "2026-10")
        self.assertEqual(set(hist["Comparison"].str[-4:-1]), {"MoM", "YoY"})
        self.assertTrue(dashboard_frames(self.ds, UNDATED)["verticals"].shape[0] > 0)

    def test_removing_files_removes_rows(self):
        with tempfile.TemporaryDirectory() as d:
            paths = generate(d)
            only_history = build_dataset([(p.name, p.read_bytes()) for p in paths if "History" in p.name])
        self.assertEqual(len(only_history.periods), 22)
        self.assertFalse(only_history.has_undated)


if __name__ == "__main__":
    unittest.main()
