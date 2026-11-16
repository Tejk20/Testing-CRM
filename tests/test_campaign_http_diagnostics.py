import json
import unittest
from unittest.mock import patch

import requests
from engine.campaign_http_diagnostics import (
    BODY_LIMIT, SingleAttemptCampaignTransport, sanitized_response,
)


class CampaignHTTPDiagnosticsTests(unittest.TestCase):
    def response(self, body, status=400):
        r = requests.Response()
        r.status_code = status
        r._content = body.encode()
        r.headers = {'Content-Type': 'application/json; charset=utf-8',
                     'Set-Cookie': 'private-cookie', 'Location': 'https://private.test/secret'}
        return r

    def transport(self):
        t = SingleAttemptCampaignTransport(
            url='https://hook.eu1.make.com/synthetic-only', api_key='synthetic-only-secret',
            recipient='recipient@example.test', operation_key='test-operation', template_key='test-template')
        self.addCleanup(t.close)
        return t

    def invoke(self, t):
        return t(t._url, json={'name': 'Private Name', 'email': 'recipient@example.test',
                 'private-field': 'private-value', 'automation': {'event': 'outbound_campaign.requested',
                 'idempotency_key': 'test-operation', 'template_key': 'test-template'}},
                 timeout=10, headers={'x-make-apikey': 'synthetic-only-secret'}, allow_redirects=False)

    def test_400_captures_only_allowlisted_error_phrases(self):
        body=json.dumps({'error': {'message': 'Invalid API key synthetic-only-secret recipient@example.test https://private.test/token Private Name'},
                         'profile': 'other private customer'})
        d=sanitized_response(self.response(body))
        self.assertEqual(d['http_status'], 400)
        self.assertEqual(d['sanitized_body']['recognized_error_phrases'], ['invalid api key'])
        rendered=json.dumps(d)
        for secret in ('synthetic-only-secret', 'recipient@example.test', 'https://', 'Private Name', 'private-cookie', 'other private customer'):
            self.assertNotIn(secret, rendered)
        self.assertEqual(d['safe_response_headers'], {'content-type': 'application/json'})

    def test_unknown_response_content_is_omitted_and_size_bounded(self):
        d=sanitized_response(self.response('Private Person ' * BODY_LIMIT))
        self.assertTrue(d['sanitized_body']['truncated'])
        self.assertEqual(d['sanitized_body']['recognized_error_phrases'], [])
        self.assertNotIn('Private Person', json.dumps(d))

    def test_plain_text_gateway_error_is_retained_safely(self):
        d=sanitized_response(self.response('Bad request: invalid JSON at https://private.test/token'))
        self.assertEqual(d['sanitized_body']['recognized_error_phrases'], ['bad request', 'invalid json'])

    def test_one_attempt_even_if_caller_retries_after_400(self):
        t=self.transport()
        with patch.object(t._session, 'post', return_value=self.response('{"message":"Unauthorized"}')) as post:
            self.invoke(t)
            with self.assertRaises(RuntimeError):
                self.invoke(t)
        self.assertEqual(post.call_count, 1)
        self.assertFalse(post.call_args.kwargs['allow_redirects'])
        self.assertFalse(t._session.trust_env)
        self.assertEqual(t._session.get_adapter(t._url).max_retries.total, 0)
        self.assertNotIn('private-field', json.dumps(t.diagnostic))

    def test_timeout_is_uncertain_and_cannot_be_retried(self):
        t=self.transport()
        with patch.object(t._session, 'post', side_effect=requests.Timeout('secret https://private.test/token')) as post:
            with self.assertRaises(requests.RequestException) as error:
                self.invoke(t)
            with self.assertRaises(RuntimeError):
                self.invoke(t)
        self.assertEqual(post.call_count, 1)
        self.assertEqual(t.diagnostic['transport_outcome'], 'timeout')
        self.assertNotIn('private.test', str(error.exception))

    def test_redirect_is_returned_without_following_it(self):
        t=self.transport()
        with patch.object(t._session, 'post', return_value=self.response('', 302)) as post:
            self.assertEqual(self.invoke(t).status_code, 302)
        self.assertFalse(post.call_args.kwargs['allow_redirects'])

    def test_bad_url_and_reference_id_as_secret_fail_without_network(self):
        cases=[(' https://hook.eu1.make.com/test', 'synthetic'),
               ('https://hook.eu1.make.com/test?unexpected=1', 'synthetic'),
               ('https://hook.eu1.make.com/test', '281033'),
               ('https://hook.eu1.make.com/test', ' synthetic '),
               ('https://hook.eu1.make.com/test', 'synthetic\x00key'),
               ('https://hook.eu1.make.com/test', 'synthetic\x16key'),
               ('https://hook.eu1.make.com/test', 'synthetic\u200bkey'),
               ('https://hook.eu1.make.com/test', 'x' * 513)]
        with patch('requests.Session.post') as post:
            for url,key in cases:
                with self.subTest(case=cases.index((url,key))), self.assertRaises(ValueError):
                    SingleAttemptCampaignTransport(url=url,api_key=key,recipient='x',operation_key='y',template_key='z')
        post.assert_not_called()
