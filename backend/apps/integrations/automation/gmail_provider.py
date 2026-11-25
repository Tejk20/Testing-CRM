"""Native Gmail transport: bounded responses, no redirects and no transport retries."""
import base64
from datetime import UTC, datetime
from email.utils import parseaddr
from html.parser import HTMLParser
import json
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from .mail_crypto import setting

SCOPES = {"https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.send"}
API = "https://gmail.googleapis.com/gmail/v1/users/me/"


class ProviderError(Exception):
    def __init__(self, category="provider_unavailable", status=None):
        self.category, self.status = category, status
        super().__init__(category)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class TextOnly(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts, self.hidden = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.hidden += 1

    def handle_endtag(self, tag):
        if tag in {"script", "style"}:
            self.hidden = max(0, self.hidden - 1)
        if tag in {"p", "div", "br"}:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def message_payload(raw):
    payload = raw.get("payload", {})
    headers = {h.get("name", "").lower(): h.get("value", "") for h in payload.get("headers", [])}
    plain, html = [], []
    def collect(part, depth=0):
        if depth > 12:
            return
        data = part.get("body", {}).get("data", "")
        if data and not part.get("filename") and part.get("mimeType") in {"text/plain", "text/html"}:
            try:
                text = base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode("utf-8", errors="replace")[:100000]
            except (ValueError, TypeError):
                raise ProviderError("invalid_message") from None
            (plain if part["mimeType"] == "text/plain" else html).append(text)
        for child in part.get("parts", []):
            collect(child, depth + 1)
    collect(payload)
    if plain:
        body = "\n".join(plain)
    else:
        parser = TextOnly()
        parser.feed("\n".join(html))
        body = "".join(parser.parts)
    return {
        "subject": headers.get("subject", "")[:1000], "from": headers.get("from", "")[:1000],
        "reply_address": parseaddr(headers.get("reply-to") or headers.get("from", ""))[1],
        "to": headers.get("to", "")[:2000], "body": body[:100000],
        "rfc_message_id": headers.get("message-id", "")[:1000],
        "references": headers.get("references", "")[:4000],
    }


class GmailProvider:
    def _request(self, url, *, method="GET", token=None, form=None, data=None):
        headers = {"Accept": "application/json"}
        if token:
            headers["Authorization"] = "Bearer " + token
        body = None
        if form is not None:
            body = urlencode(form).encode()
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        if data is not None:
            body = json.dumps(data).encode()
            headers["Content-Type"] = "application/json"
        try:
            opener = build_opener(ProxyHandler({}), NoRedirect())
            with opener.open(Request(url, data=body, headers=headers, method=method), timeout=15) as response:
                raw = response.read(4 * 1024 * 1024 + 1)
                if len(raw) > 4 * 1024 * 1024:
                    raise ProviderError("provider_response_too_large")
                return json.loads(raw)
        except HTTPError as exc:
            raise ProviderError("provider_http_error", exc.code) from None
        except (URLError, TimeoutError, OSError, ValueError):
            raise ProviderError("provider_request_uncertain") from None

    def exchange(self, code, verifier, redirect_uri):
        return self._request("https://oauth2.googleapis.com/token", method="POST", form={
            "grant_type": "authorization_code", "code": code, "code_verifier": verifier,
            "client_id": setting("AUTOMATION_GMAIL_CLIENT_ID"),
            "client_secret": setting("AUTOMATION_GMAIL_CLIENT_SECRET"), "redirect_uri": redirect_uri,
        })

    def refresh(self, refresh_token):
        return self._request("https://oauth2.googleapis.com/token", method="POST", form={
            "grant_type": "refresh_token", "refresh_token": refresh_token,
            "client_id": setting("AUTOMATION_GMAIL_CLIENT_ID"),
            "client_secret": setting("AUTOMATION_GMAIL_CLIENT_SECRET"),
        })

    def profile(self, token):
        return self._request(API + "profile", token=token)

    def initial_messages(self, token):
        return self._request(API + "messages?" + urlencode({"labelIds": "INBOX", "maxResults": 50}), token=token)

    def history(self, token, history_id, page=None):
        query = {"startHistoryId": history_id, "maxResults": 100}
        if page:
            query["pageToken"] = page
        return self._request(API + "history?" + urlencode(query), token=token)

    def message(self, token, message_id):
        if not isinstance(message_id, str) or not message_id.isalnum():
            raise ProviderError("invalid_message_id")
        return self._request(API + "messages/" + message_id + "?format=full", token=token)

    def send(self, token, raw, thread_id=None):
        data = {"raw": base64.urlsafe_b64encode(raw).decode().rstrip("=")}
        if thread_id:
            data["threadId"] = thread_id
        return self._request(API + "messages/send", token=token, method="POST", data=data)

    def find_sent(self, token, rfc_message_id):
        return self._request(API + "messages?" + urlencode({
            "q": "in:sent rfc822msgid:" + rfc_message_id, "maxResults": 10,
        }), token=token)


def received_time(raw):
    try:
        return datetime.fromtimestamp(int(raw["internalDate"]) / 1000, tz=UTC)
    except (KeyError, ValueError, TypeError, OverflowError, OSError):
        raise ProviderError("invalid_message_timestamp") from None
