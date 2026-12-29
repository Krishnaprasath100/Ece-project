import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import main


@patch.dict(os.environ, {"ECE_GEMINI_KEY": "", "ECE_GEMINI_MODEL": ""})
class ChatTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = cls.enterClassContext(tempfile.TemporaryDirectory())
        cls.enterClassContext(patch.object(main, "get_database_url", return_value=""))
        cls.enterClassContext(patch.object(main, "DB_PATH", Path(folder) / "test.db"))
        cls.client = cls.enterClassContext(TestClient(main.app))
        cls.client.post("/account/signup", json={
            "name": "Test", "email": "test@example.org", "password": "testing1234"
        }).raise_for_status()

    def test_server_gemini_conversation(self):
        from httpx import Request, Response
        os.environ["ECE_GEMINI_KEY"] = "private-test-key"
        client = self.client
        status = client.get("/api/chat/status").json()
        self.assertNotIn("private-test-key", str(status))
        self.assertEqual(status["provider"], "gemini")
        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as post:
            post.return_value = Response(200, request=Request("POST", "https://example.org"),
                json={"candidates":[{"content":{"parts":[{"text":"Nalla irukken!"}]}}]})
            result = client.post("/api/chat", json={"language":"tanglish","messages":[
                {"role":"user","content":"Hi"}, {"role":"assistant","content":"Hello"},
                {"role":"user","content":"Epdi irukka?"}]})
            self.assertEqual(result.json(), {"answer":"Nalla irukken!"})
            self.assertTrue(post.call_args.args[0].endswith("/gemini-3.5-flash-lite:generateContent"))
            self.assertEqual(post.call_args.kwargs["headers"]["x-goog-api-key"], "private-test-key")
            contents = post.call_args.kwargs["json"]["contents"]
            self.assertEqual([m["role"] for m in contents], ["user", "model", "user"])

    @patch.dict(os.environ, {"ECE_CHAT_URL": "", "ECE_CHAT_MODEL": ""})
    def test_local_default(self):
        client = self.client
        self.assertEqual(client.get('/api/chat/status').json(), {'configured': False})
        result = client.post('/api/chat', json={'messages': [{'role': 'user', 'content': 'hi'}]})
        self.assertEqual(result.status_code, 503)

    @patch.dict(os.environ, {"ECE_CHAT_URL": "https://example.org/chat/completions",
                             "ECE_CHAT_MODEL": "mock", "ECE_CHAT_KEY": "private"})
    def test_chat_history_and_key(self):
        client = self.client
        self.assertNotIn('private', client.get('/api/chat/status').text)
        messages = [{'role': 'user', 'content': 'Explain LEDs'},
                    {'role': 'assistant', 'content': 'Light emitting diodes'},
                    {'role': 'user', 'content': 'Tell me more'}]
        with patch('httpx.AsyncClient.post', new_callable=AsyncMock) as post:
            from httpx import Request, Response
            post.return_value = Response(200, request=Request('POST', 'https://example.org'),
                                        json={'choices': [{'message': {'content': 'Reply'}}]})
            result = client.post('/api/chat', json={'messages': messages})
            self.assertEqual(result.json(), {'answer': 'Reply'})
            self.assertEqual(post.call_args.kwargs['json']['messages'][1:], messages)


    @patch.dict(os.environ, {"ECE_CHAT_URL": "", "ECE_CHAT_MODEL": ""})
    def test_language_and_preview(self):
        from httpx import Request, Response
        client = self.client
        for provider, host in [('openai','api.openai.com'),('gemini','generativelanguage.googleapis.com')]:
            with self.subTest(provider=provider), patch('httpx.AsyncClient.post', new_callable=AsyncMock) as post:
                answer = 'சரி!\n[[PLAN: Parking distance indicator | below 30]]'
                data = ({"candidates":[{"content":{"parts":[{"thought":True,"text":"hidden"},{"text":answer}]}}]}
                        if provider == "gemini" else {"choices":[{"message":{"content":answer}}]})
                post.return_value = Response(200,request=Request('POST','https://example.org'),json=data)
                response = client.post('/api/chat', headers={'Authorization':'Bearer fake-test-only'},json={
                    'messages':[{'role':'user','content':'Parking sensor pannanum'}],
                    'language':'tanglish','model':'test','provider':provider})
                self.assertEqual(response.json()['answer'],'சரி!')
                self.assertEqual(response.json()['draft']['limit'],30)
                payload = post.call_args.kwargs['json']
                if provider == 'gemini':
                    self.assertTrue(post.call_args.args[0].endswith('/models/test:generateContent'))
                    self.assertEqual(post.call_args.kwargs['headers'], {'x-goog-api-key': 'fake-test-only'})
                    self.assertIn('Tanglish', payload['systemInstruction']['parts'][0]['text'])
                    self.assertEqual(payload['contents'][0]['role'], 'user')
                else:
                    self.assertIn('Tanglish',payload['messages'][0]['content'])
                self.assertTrue(post.call_args.args[0].startswith('https://'+host+'/'))
                self.assertNotIn('fake-test-only',response.text)
                self.assertFalse(client.get('/api/chat/status').json()['configured'])

    def test_no_arbitrary_model_actions(self):
        from app.chat import chat_result
        self.assertNotIn('draft',chat_result('Hello'))
        self.assertNotIn('draft',chat_result('Hello\n[[PLAN: Unknown | above 20]]'))
        self.assertNotIn('draft',chat_result('Hello\n[[PLAN: Motion detector | above 80]]'))

    @patch.dict(os.environ, {"ECE_CHAT_URL": "", "ECE_CHAT_MODEL": "", "ECE_GEMINI_KEY": ""})
    def test_backend_encrypted_api_key_vault_and_isolation(self):
        from httpx import Request, Response
        secret_key = "AIzaSySecretBackendOnlyKey9876"
        saved = self.client.put("/api/chat/key", json={
            "provider": "gemini",
            "model": "gemini-3.5-flash-lite",
            "api_key": secret_key,
        })
        self.assertEqual(saved.status_code, 200)
        self.assertNotIn(secret_key, saved.text)
        self.assertEqual(saved.json()["key_hint"], "••••9876")
        self.assertEqual(saved.json()["source"], "account")

        # Verify key is encrypted at rest in the database (raw key is not in ciphertext).
        with main.connect() as db:
            row = db.execute("SELECT encrypted_key FROM member_api_keys").fetchone()
            self.assertIsNotNone(row)
            self.assertNotIn(secret_key, row["encrypted_key"])

        # Verify status never leaks the raw key.
        status = self.client.get("/api/chat/status")
        self.assertEqual(status.status_code, 200)
        self.assertNotIn(secret_key, status.text)
        self.assertTrue(status.json()["configured"])

        # Verify chat works without sending any Authorization header from the browser.
        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as post:
            post.return_value = Response(200, request=Request("POST", "https://example.org"),
                json={"candidates": [{"content": {"parts": [{"text": "Secure reply"}]}}]})
            res = self.client.post("/api/chat", json={"messages": [{"role": "user", "content": "Hello"}]})
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json(), {"answer": "Secure reply"})
            self.assertEqual(post.call_args.kwargs["headers"]["x-goog-api-key"], secret_key)

        # Verify unauthenticated and other-user requests cannot access or use the key.
        anon = TestClient(main.app)
        self.assertEqual(anon.get("/api/chat/status").status_code, 401)
        other = TestClient(main.app)
        other.post("/account/signup", json={
            "name": "Other", "email": "other@example.org", "password": "otherpassword123"
        }).raise_for_status()
        self.assertFalse(other.get("/api/chat/status").json()["configured"])
        self.assertEqual(other.post("/api/chat", json={"messages": [{"role": "user", "content": "hi"}]}).status_code, 503)

        # Clean up stored key so sibling tests keep default unconfigured state.
        deleted = self.client.delete("/api/chat/key")
        self.assertEqual(deleted.status_code, 200)
        self.assertFalse(self.client.get("/api/chat/status").json()["configured"])

    def test_openai_model_list(self):
        from httpx import Request, Response
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock) as get:
            get.return_value = Response(200, request=Request("GET","https://example.org"),
                json={"data":[{"id":"gpt-example"},{"id":"gpt-image-test"},{"id":"gpt-realtime-test"},{"id":"embedding"}]})
            result = self.client.get("/api/chat/models/openai",headers={"Authorization":"Bearer test-only-key"})
            self.assertEqual(result.json(), {"models":["gpt-example"]})
            self.assertEqual(get.call_args.kwargs["headers"], {"Authorization":"Bearer test-only-key"})

    def test_gemini_model_pages(self):
        from httpx import Request, Response
        with patch("httpx.AsyncClient.get", new_callable=AsyncMock) as get:
            get.side_effect = [Response(200,request=Request("GET","https://example.org"),json=page) for page in [
                {"models":[{"name":"models/gemini-x","supportedGenerationMethods":["generateContent"]}],
                 "nextPageToken":"second"},
                {"models":[{"name":"models/gemini-y","supportedGenerationMethods":["generateContent"]},
                           {"name":"models/gemini-z","supportedGenerationMethods":["embedContent"]}]}]]
            result = self.client.get("/api/chat/models/gemini",headers={"Authorization":"Bearer test-only-key"})
            self.assertEqual(result.json(),{"models":["gemini-y","gemini-x"]})
            self.assertEqual(get.call_args.kwargs["params"]["pageToken"],"second")
            self.assertEqual(get.call_args.kwargs["headers"],{"x-goog-api-key":"test-only-key"})

    def test_gemini_failures(self):
        from httpx import Request, Response, ReadTimeout
        client = self.client
        body = {"provider": "gemini", "model": "gemini-example",
                "messages": [{"role": "user", "content": "hi"}]}
        headers = {"Authorization": "Bearer fake-test-only"}
        for code, data, expected, message in [
            (400, {"error": {"reason": "API_KEY_INVALID"}}, 401, "key"),
            (403, {"error": "fake-test-only"}, 403, "Access denied"),
            (404, {}, 502, "Reload"),
            (429, {}, 429, "quota"),
            (200, {"promptFeedback": {"blockReason": "SAFETY"}}, 422, "blocked"),
            (200, {"candidates": []}, 502, "no text"),
        ]:
            with self.subTest(code=code, data=data), patch("httpx.AsyncClient.post", new_callable=AsyncMock) as post:
                post.return_value = Response(code, request=Request("POST", "https://example.org"), json=data)
                result = client.post("/api/chat", headers=headers, json=body)
                self.assertEqual(result.status_code, expected)
                self.assertIn(message, result.json()["detail"])
                self.assertNotIn("fake-test-only", result.text)
                self.assertEqual(post.await_count, 1)
        with patch("httpx.AsyncClient.post", side_effect=ReadTimeout("timeout")):
            result = client.post("/api/chat", headers=headers, json=body)
            self.assertEqual(result.status_code, 504)

    @patch("app.chat.sleep", new_callable=AsyncMock)
    @patch("httpx.AsyncClient.post", new_callable=AsyncMock)
    def test_gemini_unavailable(self, post, sleep):
        from httpx import Request, Response
        from unittest.mock import call
        client = self.client
        body = {"provider": "gemini", "model": "gemini-example",
                "messages": [{"role": "user", "content": "hi"}]}

        def send():
            return client.post("/api/chat", headers={"Authorization": "Bearer fake-test-only"}, json=body)

        busy = Response(503)
        success = Response(200, request=Request("POST", "https://example.org"),
                           json={"candidates": [{"content": {"parts": [{"text": "Hello!"}]}}]})
        post.side_effect = [busy, busy, success]
        self.assertEqual(send().json(), {"answer": "Hello!"})
        self.assertEqual(sleep.await_args_list, [call(1), call(2)])
        self.assertEqual(post.await_args_list, [post.await_args] * 3)
        post.reset_mock()
        post.side_effect = [busy] * 3
        result = send()
        self.assertEqual(result.status_code, 503)
        self.assertIn("another model", result.json()["detail"])
        self.assertEqual(post.await_count, 3)
        post.reset_mock()
        post.side_effect = [Response(503, headers={"Retry-After": "60"})]
        self.assertEqual(send().status_code, 503)
        self.assertEqual(post.await_count, 1)
