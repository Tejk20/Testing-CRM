import uuid

from .tenancy import clear_current_org


class RequestContextMiddleware:
    """Adds a request id and guarantees tenant context never leaks between requests."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        clear_current_org()
        request.request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        try:
            response = self.get_response(request)
        finally:
            clear_current_org()
        response["X-Request-ID"] = request.request_id
        return response
