"""One-attempt campaign transport with deliberately lossy, allowlisted diagnostics.

No URL, credential, payload value, raw response, or exception message is retained.
Unknown response wording is omitted rather than guessed safe to log.
"""
from datetime import UTC, datetime
import json
import re
from urllib.parse import urlparse
from uuid import uuid4

import requests

BODY_LIMIT = 8192
BODY_FIELDS = frozenset({'code', 'error', 'message', 'detail', 'description'})
PAYLOAD_FIELDS = frozenset({'name', 'email', 'preferred_destination', 'last_booking_date',
                            'loyalty_tier', 'interests', 'automation'})
SIGNALS = (
    'invalid api key', 'missing api key', 'unauthorized', 'access denied',
    'invalid token', 'invalid authorization', 'invalid json', 'bad request',
    'webhook not found', 'webhook is disabled', 'scenario is inactive',
    'validation failed', 'invalid_demo_request', 'payload too large',
    'unsupported media type', 'ip not allowed', 'rate limit',
)


def sanitized_response(response):
    """Keep canonical known error phrases only, never arbitrary server strings."""
    raw = response.content[:BODY_LIMIT]
    text = raw.decode('utf-8', errors='replace')
    candidates = []
    source = 'text'
    try:
        parsed = json.loads(text)
        source = 'json'
        def collect(value, depth=0):
            if depth > 3 or not isinstance(value, dict):
                return
            for key in BODY_FIELDS:
                item = value.get(key)
                if isinstance(item, str):
                    candidates.append(item)
                elif isinstance(item, dict):
                    collect(item, depth + 1)
        collect(parsed)
    except (ValueError, TypeError):
        candidates.append(text)
    signals = sorted({signal for value in candidates for signal in SIGNALS
                      if re.search(r'(?<![a-z0-9])' + re.escape(signal) + r'(?![a-z0-9])',
                                   value.casefold())})
    # Header values are also restricted; all other headers are discarded.
    headers = {}
    media_type = response.headers.get('Content-Type', '').split(';', 1)[0].strip().lower()
    if media_type in {'application/json', 'text/plain', 'text/html'}:
        headers['content-type'] = media_type
    retry_after = response.headers.get('Retry-After', '')
    if re.fullmatch(r'[0-9]{1,6}', retry_after):
        headers['retry-after'] = retry_after
    return {
        'http_status': response.status_code,
        'safe_response_headers': headers,
        'sanitized_body': {
            'source': source, 'recognized_error_phrases': signals,
            'unrecognized_content_omitted': bool(raw),
            'truncated': len(response.content) > BODY_LIMIT,
        },
    }


class SingleAttemptCampaignTransport:
    """Inject into the existing sender only for an explicitly approved test."""
    def __init__(self, *, url, api_key, recipient, operation_key, template_key):
        parsed = urlparse(url)
        if (url != url.strip() or parsed.scheme != 'https'
                or parsed.hostname != 'hook.eu1.make.com' or parsed.query
                or parsed.fragment or parsed.username or parsed.password
                or parsed.port not in (None, 443) or re.search(r'\s', url)):
            raise ValueError('Unexpected webhook endpoint configuration')
        if (not api_key or api_key != api_key.strip() or len(api_key) > 512
                or any(ord(char) < 32 or ord(char) >= 127 for char in api_key)
                or api_key.isdecimal()
                or api_key.startswith(('"', "'")) or api_key.endswith(('"', "'"))):
            raise ValueError('Invalid webhook secret configuration')
        self._url, self._key = url, api_key
        self._recipient, self._operation_key, self._template_key = recipient, operation_key, template_key
        self._session = requests.Session()
        self._session.trust_env = False
        self._session.mount('https://', requests.adapters.HTTPAdapter(max_retries=0))
        self.calls = 0
        self.diagnostic = None

    def __call__(self, url, *, json, timeout, headers, allow_redirects):
        if self.calls:
            raise RuntimeError('Single-request budget exhausted; no retry permitted')
        automation = json.get('automation', {})
        if (url != self._url or headers != {'x-make-apikey': self._key}
                or allow_redirects is not False or json.get('email') != self._recipient
                or automation.get('idempotency_key') != self._operation_key
                or automation.get('template_key') != self._template_key
                or automation.get('event') != 'outbound_campaign.requested'):
            raise ValueError('Unexpected controlled request')
        self.calls = 1
        self.diagnostic = {
            'request_id': str(uuid4()), 'requested_at': datetime.now(UTC).isoformat(),
            'method': 'POST', 'payload_field_names': sorted(PAYLOAD_FIELDS.intersection(json)),
            'unrecognized_field_count': len(set(json) - PAYLOAD_FIELDS),
            'attempt': 1, 'redirects_allowed': False,
        }
        try:
            response = self._session.post(url, json=json, timeout=timeout,
                                          headers=headers, allow_redirects=False)
        except requests.RequestException as exc:
            self.diagnostic['transport_outcome'] = (
                'timeout' if isinstance(exc, requests.Timeout) else 'request_error'
            )
            # The exception can contain the full URL: do not propagate it.
            raise requests.RequestException('Controlled request uncertain; do not retry') from None
        self.diagnostic.update(sanitized_response(response))
        return response

    def close(self):
        self._session.close()
