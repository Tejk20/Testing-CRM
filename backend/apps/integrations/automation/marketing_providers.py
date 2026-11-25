"""A stable report interface. Live transports are deliberately disconnected during development."""
from datetime import timedelta


class DisconnectedAnalyticsProvider:
    def report(self, start, end):
        return {"mode": "not_connected", "source": None, "totals": None, "daily": [],
                "message": "No live analytics source is connected. Configure and authorize it after deployment."}


class SyntheticAnalyticsProvider:
    def report(self, start, end):
        daily = []
        cursor = start
        while cursor <= end:
            seed = cursor.toordinal() % 7
            daily.append({"date": cursor.isoformat(), "active_users": 110 + seed * 8,
                "sessions": 150 + seed * 9, "enquiries": 3 + seed % 3,
                "organic_clicks": 35 + seed * 3, "impressions": 900 + seed * 50})
            cursor += timedelta(days=1)
        totals = {key: sum(row[key] for row in daily) for key in ("active_users", "sessions", "enquiries", "organic_clicks", "impressions")}
        totals["ctr_percent"] = round(totals["organic_clicks"] / totals["impressions"] * 100, 2)
        totals["enquiry_rate_percent"] = round(totals["enquiries"] / totals["active_users"] * 100, 2)
        return {"mode": "synthetic_demo", "source": "generated_demo_fixture", "totals": totals, "daily": daily,
                "message": "SYNTHETIC DEMO — not measured website visitors, search rankings or customer activity."}
