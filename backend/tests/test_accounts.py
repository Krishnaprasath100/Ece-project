import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import main


class Accounts(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(main, "DB_PATH", Path(folder) / "test.db"))
        self.enterContext(patch.object(main, "get_database_url", return_value=""))
        self.enterContext(patch.dict("os.environ", ECE_ADMIN_KEY="test"))
        self.owner = self.enterContext(TestClient(main.app))
        self.member = TestClient(main.app)
        self.data = dict(name="Student", email="test@example.org", password="testing1234")

    def test_admin_and_project_boundaries(self):
        self.assertEqual(self.member.get("/api/admin/members").status_code, 401)
        self.assertEqual(self.member.get("/workspace").url.path, "/login")
        self.assertEqual(self.member.get("/api/chat/models/openai").status_code, 401)
        self.owner.post("/account/signup", json=dict(self.data, setup="test", email="lab@example.org")).raise_for_status()
        self.assertEqual(self.member.post("/account/signup", json=dict(self.data, setup="test")).status_code, 409)
        self.member.post("/account/signup", json=self.data).raise_for_status()
        self.assertEqual(self.member.get("/api/admin/members").status_code, 403)
        self.assertEqual(self.member.get("/api/projects").json(), [])
        project = self.owner.get("/api/projects").json()[0]["id"]
        path = f"/api/projects/{project}"
        self.assertEqual(self.member.get(path + "/circuit").status_code, 404)
        self.assertEqual(self.member.delete(path).status_code, 404)
        self.owner.get(path).raise_for_status()
        with main.connect() as db:
            db.execute("INSERT INTO circuit_workspaces(project_id,workspace_json) VALUES(?,?)",
                       (project, '{"nodes":[{}]}'))
        self.assertTrue(self.owner.get("/api/circuit-history").json())
        self.assertEqual(self.member.get("/api/circuit-history").json(), [])
        uid = self.member.get("/account/me").json()["id"]
        endpoint = f"/api/admin/members/{uid}"
        self.owner.patch(endpoint, json={"active": False}).raise_for_status()
        self.assertEqual(self.member.get("/api/projects").status_code, 401)
        self.owner.patch(endpoint, json={"active": True}).raise_for_status()
        self.member.post("/account/login", json=self.data).raise_for_status()

    def test_recovery_rotates_code_and_revokes_sessions(self):
        code = self.member.post("/account/signup", json=self.data).json()["code"]
        reset = dict(self.data, password="anotherpassword", recovery=code)
        self.owner.post("/account/forgot-password", json=reset).raise_for_status()
        self.assertEqual(self.member.get("/api/projects").status_code, 401)
        self.assertEqual(self.member.post("/account/forgot-password", json=reset).status_code, 400)
        self.assertEqual(self.member.post("/account/login", json=self.data).status_code, 401)
        self.member.post("/account/login", json=reset).raise_for_status()

    def test_profile_and_password_updates(self):
        self.member.post("/account/signup", json=self.data).raise_for_status()
        updated = self.member.patch("/account/profile", json={
            "name": "Updated Student",
            "email": "updated@example.org",
            "focus": "Robotics",
            "bio": "Working on ESP32 rovers.",
        })
        self.assertEqual(updated.status_code, 200)
        body = updated.json()
        self.assertEqual(body["name"], "Updated Student")
        self.assertEqual(body["email"], "updated@example.org")
        self.assertEqual(body["focus"], "Robotics")
        self.assertEqual(body["bio"], "Working on ESP32 rovers.")
        bad = self.member.post("/account/password", json={
            "current_password": "wrongpassword",
            "new_password": "newpassword123",
        })
        self.assertEqual(bad.status_code, 400)
        ok = self.member.post("/account/password", json={
            "current_password": self.data["password"],
            "new_password": "newpassword123",
        })
        self.assertEqual(ok.status_code, 200)
        self.member.post("/account/logout").raise_for_status()
        self.member.post("/account/login", json={
            "email": "updated@example.org",
            "password": "newpassword123",
        }).raise_for_status()
