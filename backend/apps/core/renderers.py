from rest_framework.renderers import JSONRenderer


class EnvelopeRenderer(JSONRenderer):
    """Success -> {"success": true, "data": ...}. Errors are already enveloped by the exception handler."""

    def render(self, data, accepted_media_type=None, renderer_context=None):
        response = (renderer_context or {}).get("response")
        if response is not None and response.status_code >= 400:
            payload = data
        else:
            payload = {"success": True, "data": data}
        return super().render(payload, accepted_media_type, renderer_context)
