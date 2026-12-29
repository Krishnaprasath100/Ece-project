from unittest.mock import patch
import unittest
import tempfile
from pathlib import Path
import sys

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import main


class EceLabApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enterClassContext(patch.object(main, "get_database_url", return_value=""))
        cls.addClassCleanup(setattr, main, "DB_PATH", main.DB_PATH)
        cls.temp_dir = tempfile.TemporaryDirectory()
        main.DB_PATH = Path(cls.temp_dir.name) / 'test.sqlite3'
        cls.client = TestClient(main.app)
        cls.client.__enter__()
        with patch.dict("os.environ", ECE_ADMIN_KEY="test"):
            cls.client.post("/account/signup", json={"name":"Test","email":"test@example.org","password":"testing1234","setup":"test"}).raise_for_status()

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)
        cls.temp_dir.cleanup()

    def test_health_and_dashboard_use_database_counts(self):
        health = self.client.get('/api/health')
        dashboard = self.client.get('/api/dashboard')
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()['status'], 'ok')
        self.assertGreaterEqual(dashboard.json()['stats']['projects'], 1)
        self.assertTrue(all('id' in project for project in dashboard.json()['popular_projects']))

    def test_create_search_save_and_fetch_project(self):
        created = self.client.post('/api/projects', json={
            'title': 'API test workspace', 'category': 'Robotics', 'level': 'Beginner',
            'summary': 'Temporary project used to exercise persistence.', 'board': 'Unselected'
        })
        self.assertEqual(created.status_code, 201)
        project_id = created.json()['id']
        self.assertEqual(self.client.get('/api/projects?q=API%20test%20workspace').json()[0]['id'], project_id)
        saved = self.client.patch(f'/api/projects/{project_id}/saved')
        self.assertTrue(saved.json()['saved'])
        self.assertEqual(self.client.get(f'/api/projects/{project_id}').json()['title'], 'API test workspace')
        edited = self.client.patch(f'/api/projects/{project_id}', json={'title': 'Edited workspace'})
        self.assertEqual(edited.json()['title'], 'Edited workspace')
        duplicate = self.client.post(f'/api/projects/{project_id}/duplicate')
        self.assertEqual(duplicate.status_code, 201)
        self.assertEqual(duplicate.json()['title'], 'Edited workspace copy')
        self.assertTrue(self.client.delete(f"/api/projects/{duplicate.json()['id']}").json()['deleted'])

    def test_catalogues_disclose_unavailable_integration(self):
        components = self.client.get('/api/components').json()
        boards = self.client.get('/api/boards').json()
        modules = self.client.get('/api/modules').json()
        self.assertGreaterEqual(len(components), 50)
        self.assertGreaterEqual(len(boards), 10)
        self.assertTrue(all(x['price_inr'] is None for x in components))
        self.assertTrue(all(x['supplier_inventory'] == 'not checked' for x in components))
        self.assertTrue(all(x['pin_configuration'] is None for x in components))
        self.assertTrue(any(x['id'] == 'simulation-lab' and x['state'] == 'Virtual logic demos' for x in modules))

    def test_circuit_workspace_persists_and_never_marks_electrically_approved(self):
        project = self.client.post('/api/projects', json={'title':'Circuit workspace test'}).json()
        workspace = {'nodes': [{'id': 'n1',
            'component_id': 'custom',
            'label': 'Driver output',
            'x': 10,
            'y': 10,
            'metadata_source': 'user_entered',
            'pins': [{'id': 'out',
                      'name': 'OUT',
                      'direction': 'output',
                      'signal_type': 'digital'}]},
           {'id': 'n2',
            'component_id': 'custom',
            'label': 'Controller input',
            'x': 300,
            'y': 10,
            'metadata_source': 'user_entered',
            'pins': [{'id': 'in',
                      'name': 'IN',
                      'direction': 'input',
                      'signal_type': 'digital'}]}],
 'edges': [{'id': 'e1',
            'source': 'n1',
            'source_pin': 'out',
            'target': 'n2',
            'target_pin': 'in'}],
 'zoom': 1}
        saved = self.client.put(f"/api/projects/{project['id']}/circuit", json=workspace)
        checked = self.client.post(f"/api/projects/{project['id']}/circuit/validate", json=workspace).json()
        loaded = self.client.get(f"/api/projects/{project['id']}/circuit").json()
        self.assertTrue(saved.json()['saved'])
        self.assertEqual(loaded['edges'][0]['id'], 'e1')
        self.assertFalse(checked['electrical_approval'])
        self.assertEqual(checked['status'], 'manual_electrical_review_required')

    def test_firmware_visual_workspace_virtual_session_and_assistant(self):
        project = self.client.post('/api/projects', json={'title':'Workspace persistence test'}).json()
        firmware = self.client.put(f"/api/projects/{project['id']}/firmware", json={'filename':'main.ino','language':'arduino','content':'void setup() {}'}).json()
        self.assertEqual(firmware['content'], 'void setup() {}')
        scene = self.client.put(f"/api/projects/{project['id']}/workspace/assembly", json={'objects':[{'id':'o1','type':'board'}],'settings':{}}).json()
        self.assertEqual(scene['objects'][0]['id'], 'o1')
        session = self.client.post(f"/api/simulations?project_id={project['id']}", json={'demo_id':'water-level','output_summary':'Virtual session'}).json()
        self.assertEqual(session['project_id'], project['id'])
        answer = self.client.post('/api/assistant', json={'query':'connect ESP32 GPIO to motor'}).json()
        self.assertFalse(answer['model_connected'])
        self.assertIn("can't approve", answer['answer'])

    def test_circuit_history_tracks_saved_workspaces_with_attached_firmware(self):
        project = self.client.post('/api/projects', json={'title': 'History test circuit', 'board': 'Arduino Uno'}).json()
        pid = project['id']
        code = 'void setup() { pinMode(8, OUTPUT); }\nvoid loop() { digitalWrite(8, HIGH); }\n'
        self.client.put(f'/api/projects/{pid}/firmware', json={
            'filename': 'main.ino', 'language': 'arduino', 'content': code
        })
        workspace = {
            'nodes': [{'id': 'u1', 'component_id': 'board-arduino-uno', 'label': 'Uno', 'x': 40, 'y': 40, 'pins': []}],
            'edges': [],
            'zoom': 1,
        }
        self.client.put(f'/api/projects/{pid}/circuit', json=workspace)
        history = self.client.get(f'/api/circuit-history?project_id={pid}').json()
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]['project_id'], pid)
        self.assertEqual(history[0]['node_count'], 1)
        self.assertEqual(history[0]['firmware'][0]['filename'], 'main.ino')
        self.assertEqual(history[0]['firmware'][0]['content'], code)
        deleted = self.client.delete(f"/api/circuit-history/{history[0]['id']}").json()
        self.assertTrue(deleted['deleted'])


if __name__ == '__main__':
    unittest.main()
