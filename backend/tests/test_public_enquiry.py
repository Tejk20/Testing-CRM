import uuid

from django.test import override_settings
from rest_framework.test import APIClient

from apps.integrations.models import AutomationAction
from apps.sales.models import Lead
from tests.test_action_center import ActionCenterTests


@override_settings(CRM_PUBLIC_ENQUIRY_ORG_SLUG="synthetic-travel")
class PublicEnquiryTests(ActionCenterTests):
    def test_anonymous_enquiries_route_to_each_department_once(self):
        client = APIClient()
        for department in ("sales", "accounts", "operations"):
            payload = {
                "name": "Example Customer", "email": "public-enquiry@example.com",
                "subject": "Question from an advert", "message": "Please contact me.",
                "source": "youtube", "department": department,
                "submission_id": str(uuid.uuid4()),
            }
            for _ in range(2):
                response = client.post("/api/v1/public/enquiries/", payload, format="json")
                self.assertEqual(response.status_code, 201, response.content)
            enquiry = AutomationAction.objects.get(source_key=f"enquiry:{payload['submission_id']}")
            self.assertEqual(enquiry.department, department)
            self.assertIn("Source: youtube", enquiry.details)
            role = next(key for key, person in self.fixture.people.items()
                        if person.user.id == enquiry.assigned_to_id)
            self.assertTrue(any(item["id"] == str(enquiry.id) for item in self.overview(role)["items"]))
            self.assertFalse(any(item["id"] == str(enquiry.id) for item in self.overview("other_ceo")["items"]))
        self.assertEqual(Lead.all_objects.filter(email="public-enquiry@example.com", source="youtube").count(), 1)
