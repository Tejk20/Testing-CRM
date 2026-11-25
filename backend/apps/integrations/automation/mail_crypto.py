"""Fail-closed envelope storage. Never derive an encryption key from Django's secret."""
import json
import os

from django.conf import settings
from rest_framework.exceptions import APIException


class MailConfigurationError(APIException):
    status_code = 503
    default_detail = "Mailbox configuration is incomplete. Contact the application administrator."
    default_code = "mail_configuration_required"


def setting(name, default=""):
    return getattr(settings, name, os.environ.get(name, default))


def cipher():
    try:
        from cryptography.fernet import Fernet
        return Fernet(setting("AUTOMATION_MAIL_ENCRYPTION_KEY").encode())
    except (ImportError, ValueError, TypeError, AttributeError):
        raise MailConfigurationError() from None


def encrypt(value):
    return cipher().encrypt(json.dumps(value, ensure_ascii=False).encode()).decode()


def decrypt(value):
    from cryptography.fernet import InvalidToken
    try:
        return json.loads(cipher().decrypt(value.encode()))
    except (InvalidToken, ValueError, UnicodeError, AttributeError):
        raise MailConfigurationError() from None
