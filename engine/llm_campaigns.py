"""Provider-agnostic, local-safe campaign generation for demonstrations.

No provider SDK or credential is used here.  Live providers are injected by a
future Make.com scenario or an approved adapter; the built-in provider is
deterministic and exists only for local demonstrations and tests.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping, Protocol

from engine.email_templates import EMAIL_TEMPLATES


@dataclass(frozen=True)
class LLMConfiguration:
    provider: str = "mock"
    model: str = "local-demo-v1"
    max_output_tokens: int = 300


@dataclass(frozen=True)
class GeneratedCampaignEmail:
    subject: str
    body: str
    provider: str
    model: str
    used_fallback: bool
    failure_category: str | None = None


class CampaignLLMProvider(Protocol):
    def generate(
        self,
        *,
        customer: Mapping[str, str],
        template_key: str,
        configuration: LLMConfiguration,
    ) -> tuple[str, str]: ...


class MockCampaignLLM:
    """Deterministic provider used only with synthetic customer data."""

    def generate(
        self,
        *,
        customer: Mapping[str, str],
        template_key: str,
        configuration: LLMConfiguration,
    ) -> tuple[str, str]:
        if template_key not in EMAIL_TEMPLATES:
            raise ValueError("unknown_template")
        name = _value(customer, "name", "there")
        destination = _value(customer, "preferred_destination", "a future trip")
        interests = _value(customer, "interests", "the experiences you enjoy")
        loyalty_tier = _value(customer, "loyalty_tier", "")
        booking_date = _value(customer, "last_booking_date", "")

        if template_key == "loyalty_appreciation_v1" and loyalty_tier:
            subject = f"A travel idea for your {loyalty_tier} journey"
            opening = f"Thank you for being part of our {loyalty_tier} community."
        else:
            subject = f"A travel idea for {destination}"
            opening = "We wanted to share one travel idea that may suit you."

        history = (
            f" Your last recorded booking date was {booking_date}."
            if booking_date
            else ""
        )
        body = (
            f"Hello {name},\n\n{opening} Based on your interest in {interests}, "
            f"{destination} could be worth exploring when the time is right.{history} "
            "Reply if you would like help planning a trip.\n\nBest,\nSnatcho Travel Team"
        )
        return subject, body


def _value(customer: Mapping[str, str], field: str, fallback: str) -> str:
    value = str(customer.get(field, "") or "").strip()
    return value or fallback


def fallback_campaign_email(
    *,
    customer: Mapping[str, str],
    template_key: str,
    configuration: LLMConfiguration,
    failure_category: str,
) -> GeneratedCampaignEmail:
    if template_key not in EMAIL_TEMPLATES:
        raise ValueError("unknown_template")
    name = _value(customer, "name", "there")
    destination = _value(customer, "preferred_destination", "your next trip")
    interests = _value(customer, "interests", "")
    tier = _value(customer, "loyalty_tier", "")
    booking_date = _value(customer, "last_booking_date", "")
    context = ""
    if tier:
        context += f" Thank you for being part of our {tier} community."
    if interests:
        context += f" We can help you plan around your interests in {interests}."
    if booking_date:
        context += f" Your last recorded booking date was {booking_date}."
    subject = f"Planning inspiration for {destination}"
    body = (
        f"Hello {name},\n\nWe would be happy to help with ideas for {destination}.{context} "
        "Reply when you are ready to plan, and our team will help with the next steps."
        "\n\nBest,\nSnatcho Travel Team"
    )
    return GeneratedCampaignEmail(
        subject=subject,
        body=body,
        provider=configuration.provider,
        model=configuration.model,
        used_fallback=True,
        failure_category=failure_category,
    )


def generate_campaign_email(
    *,
    customer: Mapping[str, str],
    template_key: str = "travel_reengagement_v1",
    configuration: LLMConfiguration = LLMConfiguration(),
    provider: CampaignLLMProvider | None = None,
) -> GeneratedCampaignEmail:
    """Generate local/demo content and fall back safely on provider failure."""
    if template_key not in EMAIL_TEMPLATES:
        raise ValueError("unknown_template")
    active_provider = provider or MockCampaignLLM()
    try:
        subject, body = active_provider.generate(
            customer=customer,
            template_key=template_key,
            configuration=configuration,
        )
    except Exception as exc:
        return fallback_campaign_email(
            customer=customer,
            template_key=template_key,
            configuration=configuration,
            failure_category=type(exc).__name__,
        )
    if not isinstance(subject, str) or not subject.strip() or not isinstance(body, str) or not body.strip():
        return fallback_campaign_email(
            customer=customer,
            template_key=template_key,
            configuration=configuration,
            failure_category="invalid_provider_output",
        )
    return GeneratedCampaignEmail(
        subject=subject.strip(),
        body=body.strip(),
        provider=configuration.provider,
        model=configuration.model,
        used_fallback=False,
    )
