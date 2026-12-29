from unittest.mock import patch
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import main
from app.planner import RECIPES


class PlannerTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(main, "get_database_url", return_value=""))
        old_path = main.DB_PATH
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.addCleanup(setattr, main, "DB_PATH", old_path)
        main.DB_PATH = Path(folder.name) / 'plans.sqlite3'
        self.client = self.enterContext(TestClient(main.app))
        with patch.dict("os.environ", ECE_ADMIN_KEY="test"):
            self.client.post("/account/signup", json={"name":"Test","email":"test@example.org","password":"testing1234","setup":"test"}).raise_for_status()

    def test_deleted_projects_stay_deleted_after_restart(self):
        projects = self.client.get('/api/projects').json()
        self.assertTrue(projects)
        for project in projects:
            self.assertEqual(self.client.delete(f"/api/projects/{project['id']}").status_code, 200)
        main.initialize()
        self.assertEqual(self.client.get('/api/projects').json(), [])

    def test_build_every_example(self):
        for idea in RECIPES:
            with self.subTest(idea=idea):
                result = self.client.post('/api/planner/build', json={'idea': idea})
                self.assertEqual(result.status_code, 201, result.text)
                path = '/api/projects/' + str(result.json()['id'])
                data = self.client.get(path+'/export').json()
                self.assertEqual(data['firmware'][0]['content'], data['plan']['code'])
                self.assertEqual(len(data['assembly']['objects']), len(data['circuit']['nodes']))
                checks = self.client.post(path+'/circuit/validate', json=data['circuit']).json()
                self.assertFalse(checks['electrical_approval'])
                self.assertFalse([f for f in checks['findings'] if f['severity']=='error'])

    def test_clarify_and_refine(self):
        for idea in ['my robot', 'water and flame', 'water level above 5000']:
            self.assertIn('choices',self.client.post('/api/planner',json={'idea':idea}).json())
            self.assertEqual(self.client.post('/api/planner/build',json={'idea':idea}).status_code,422)
        refined = self.client.post('/api/planner',json={'idea':'below 275','previous':'Water level indicator'}).json()
        self.assertIn('LIMIT = 275;', refined['code'])
        self.assertIn('reading <= LIMIT', refined['code'])


    def test_combined_workspace(self):
        options = self.client.post('/api/planner', json={'idea': 'motion temperature parking'}).json()
        for i, operator in enumerate([' || ', ' && ']):
            choice = options['choices'][i]
            result = self.client.post('/api/planner/build', json={'idea': choice})
            self.assertEqual(result.status_code, 201, result.text)
            path = '/api/projects/' + str(result.json()['id'])
            data = self.client.get(path+'/export').json()
            self.assertEqual([s['pin'] for s in data['plan']['inputs']], ['D2', 'A1', 'D4'])
            self.assertIn(operator.join(['hit0', 'hit1', 'hit2']), data['firmware'][0]['content'])
            self.assertIn('pulseIn(4', data['plan']['code'])
            self.assertEqual(len(data['assembly']['objects']), 6)
            checks = self.client.post(path+'/circuit/validate', json=data['circuit']).json()
            self.assertFalse([f for f in checks['findings'] if f['severity']=='error'])

    def test_combined_chat_preview(self):
        from app.chat import chat_result
        draft = chat_result('Try this.\n[[PLAN: Motion detector + Automatic night light | all]]')['draft']
        self.assertEqual(draft['mode'], 'all')
        self.assertEqual(len(draft['inputs']), 2)
        for extra in ['Motion detector', 'Unknown', 'Blinking LED']:
            self.assertNotIn('draft', chat_result('[[PLAN: Motion detector + ' + extra + ' | any]]'))
