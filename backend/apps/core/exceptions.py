import logging

from rest_framework import exceptions
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger(__name__)


def api_exception_handler(exc, context):
    """One error shape for the whole API:
    {"success": false, "error": {"code", "message", "details", "request_id"}}
    """
    request = context.get("request")
    request_id = getattr(request, "request_id", None)
    response = drf_exception_handler(exc, context)

    if response is None:
        logger.exception("Unhandled error", exc_info=exc)
        body = {
            "code": "INTERNAL_ERROR",
            "message": "Something went wrong on our side.",
            "details": None,
            "request_id": request_id,
        }
        return Response({"success": False, "error": body}, status=500)

    if isinstance(exc, exceptions.ValidationError):
        code, message, details = "VALIDATION_ERROR", "Invalid input.", response.data
    else:
        codes = exc.get_codes() if isinstance(exc, exceptions.APIException) else "error"
        code = (codes if isinstance(codes, str) else "ERROR").upper()
        detail = getattr(exc, "detail", None)
        message = str(detail) if isinstance(detail, str) else "Request failed."
        details = None

    response.data = {
        "success": False,
        "error": {"code": code, "message": message, "details": details, "request_id": request_id},
    }
    return response
