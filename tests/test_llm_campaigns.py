import unittest

from engine.llm_campaigns import LLMConfiguration, generate_campaign_email


class FailingProvider:
    def generate(self, **_kwargs):
        raise RuntimeError("provider unavailable")


class InvalidProvider:
    def generate(self, **_kwargs):
        return "", ""


class LLMCampaignTests(unittest.TestCase):
    def setUp(self):
        self.customer = {
            "name": "Demo Traveller",
            "email": "demo@example.test",
            "preferred_destination": "Kyoto",
            "last_booking_date": "2026-04-12",
            "loyalty_tier": "Gold",
            "interests": "gardens and food tours",
        }

    def test_mock_generation_personalizes_interest_history_and_loyalty(self):
        email = generate_campaign_email(
            customer=self.customer,
            template_key="loyalty_appreciation_v1",
            configuration=LLMConfiguration(provider="mock", model="demo-model"),
        )

        self.assertFalse(email.used_fallback)
        self.assertIn("Gold", email.subject)
        self.assertIn("Kyoto", email.body)
        self.assertIn("gardens and food tours", email.body)
        self.assertIn("2026-04-12", email.body)
        self.assertEqual((email.provider, email.model), ("mock", "demo-model"))

    def test_provider_failure_uses_safe_fallback(self):
        email = generate_campaign_email(customer=self.customer, provider=FailingProvider())

        self.assertTrue(email.used_fallback)
        self.assertEqual(email.failure_category, "RuntimeError")
        self.assertIn("Kyoto", email.subject)
        for fact in ("Demo Traveller", "Kyoto", "Gold", "gardens and food tours", "2026-04-12"):
            self.assertIn(fact, email.body)
        self.assertNotIn("discount", email.body)

    def test_invalid_provider_output_uses_safe_fallback(self):
        email = generate_campaign_email(customer=self.customer, provider=InvalidProvider())

        self.assertTrue(email.used_fallback)
        self.assertEqual(email.failure_category, "invalid_provider_output")

    def test_unknown_template_is_rejected_before_provider_execution(self):
        with self.assertRaisesRegex(ValueError, "unknown_template"):
            generate_campaign_email(customer=self.customer, template_key="unknown")


if __name__ == "__main__":
    unittest.main()
