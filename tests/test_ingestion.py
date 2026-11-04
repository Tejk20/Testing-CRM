
import io
import unittest

import pandas as pd

from engine.ingestion import (
    ingest_workbook,
    ingest_multiple_workbooks,
    get_ingestion_summary,
)


class FakeUpload:
    def __init__(self, name, content):
        self.name = name
        self._content = content

    def getvalue(self):
        return self._content


def create_test_workbook():
    buffer = io.BytesIO()

    with pd.ExcelWriter(buffer, engine="openpyxl") as writer:
        data = [
            ["SUNRAJ SALES REPORT", None, None, None],
            ["Reporting Period", "October 2026", None, None],
            ["Particulars", "Count", "Net Sales", "Profit"],
            ["Ticketing", 100, 500000, 45000],
            ["Visa", 25, 100000, 20000],
        ]

        pd.DataFrame(data).to_excel(
            writer,
            sheet_name="Sales",
            index=False,
            header=False,
        )

    return buffer.getvalue()


class TestIngestion(unittest.TestCase):

    def setUp(self):
        self.content = create_test_workbook()

        self.upload = FakeUpload(
            "Sales_Report_October.xlsx",
            self.content,
        )

    def test_workbook_ingestion(self):
        result = ingest_workbook(
            self.upload,
            report_type="Sales",
            reporting_period="October 2026",
        )

        self.assertEqual(result.report_type, "Sales")
        self.assertEqual(result.sheet_names, ["Sales"])
        self.assertEqual(
            result.reporting_period,
            "October 2026",
        )

    def test_original_layout_is_preserved(self):
        result = ingest_workbook(
            self.upload,
            report_type="Sales",
        )

        sheet = result.get_sheet("Sales")

        self.assertEqual(sheet.iloc[2, 0], "Particulars")
        self.assertEqual(sheet.iloc[3, 0], "Ticketing")

    def test_header_detection(self):
        result = ingest_workbook(
            self.upload,
            report_type="Sales",
        )

        inspection = result.get_inspection("Sales")

        self.assertEqual(inspection.likely_header_row, 2)
        self.assertIn(
            "Particulars",
            inspection.detected_headers,
        )

    def test_file_hash(self):
        result = ingest_workbook(
            self.upload,
            report_type="Sales",
        )

        self.assertEqual(len(result.file_hash), 64)

    def test_ingestion_summary(self):
        result = ingest_workbook(
            self.upload,
            report_type="Sales",
        )

        summary = get_ingestion_summary({
            "Sales": result
        })

        self.assertEqual(len(summary), 1)
        self.assertEqual(
            summary.iloc[0]["Status"],
            "INGESTED",
        )

    def test_duplicate_detection(self):
        first = FakeUpload(
            "sales_one.xlsx",
            self.content,
        )

        second = FakeUpload(
            "sales_two.xlsx",
            self.content,
        )

        with self.assertRaises(ValueError):
            ingest_multiple_workbooks({
                "Sales": first,
                "Staff": second,
            })


if __name__ == "__main__":
    unittest.main()
