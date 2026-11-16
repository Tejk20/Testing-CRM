"""Normalisation used for duplicate detection. Stored values are never rewritten."""

import re


def normalize_email(value):
    return (value or "").strip().lower()


def normalize_phone(value):
    """Digits only, last 10 (drops +91 / 0 prefixes, spaces and dashes)."""
    digits = re.sub(r"\D", "", value or "")
    return digits[-10:] if len(digits) >= 7 else ""
