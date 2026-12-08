"""Exercise catalog and account write permissions with synthetic sessions."""

from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch
from uuid import uuid4

import firebase_admin
from fastapi import FastAPI
from fastapi.testclient import TestClient

with (
    patch.dict("os.environ", {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.database import get_db
    from app.models.career_model import Career
    from app.models.resource_model import LearningResource
    from app.models.roadmap_model import RoadmapStage
    from app.models.user_model import User
    from app.routes import admin_routes, career_routes, resource_routes, roadmap_routes
    from app.utils.auth_dependency import get_current_firebase_user


class CatalogAdminAuthorizationTests(TestCase):
    def setUp(self):
        career_id, stage_id, resource_id, user_id = (uuid4() for _ in range(4))
        career = {
            "title": "Fixture career", "field": "Technology", "overview": "Synthetic",
            "required_education": "Secondary", "required_skills": ["Planning"],
        }
        roadmap = {
            "title": "Fixture milestone", "career_id": str(career_id), "stage_order": 1,
            "description": "Synthetic",
        }
        resource = {
            "title": "Fixture course", "platform": "Synthetic", "url": "https://example.org/course",
            "skill": "Planning",
        }
        self.catalog = [
            ("/careers", career_id, career),
            ("/roadmaps", stage_id, roadmap),
            ("/resources", resource_id, resource),
        ]
        self.rows = {
            Career: Career(career_id=career_id, status=True, **career),
            RoadmapStage: RoadmapStage(stage_id=stage_id, status=True, **{**roadmap, "career_id": career_id}),
            LearningResource: LearningResource(resource_id=resource_id, status=True, **resource),
            User: SimpleNamespace(user_id=user_id, full_name="Synthetic learner", email="learner@example.org",
                                  firebase_uid="fixture-target", role="student", status="active"),
        }
        self.actor = None
        self.db = Mock()
        self.db.query.side_effect = self.query_model
        self.app = FastAPI()
        for routes in (admin_routes, career_routes, roadmap_routes, resource_routes):
            self.app.include_router(routes.router)
        self.app.dependency_overrides[get_db] = lambda: self.db
        firebase_get_user = patch.object(admin_routes.firebase_auth, "get_user", return_value=SimpleNamespace(disabled=False))
        firebase_update_user = patch.object(admin_routes.firebase_auth, "update_user")
        firebase_get_user.start()
        firebase_update_user.start()
        self.addCleanup(firebase_get_user.stop)
        self.addCleanup(firebase_update_user.stop)
        self.client = self.enterContext(TestClient(self.app))

    def query_model(self, model):
        def filtered(*predicates):
            identity_lookup = model is User and predicates[0].left.key == "firebase_uid"
            if identity_lookup:
                lookup_uid = str(getattr(predicates[0].right, "value", ""))
                row = self.actor if lookup_uid == "fixture-actor" else None
            else:
                row = self.rows[model]
            result = Mock()
            result.first.return_value = row
            result.all.return_value = [row]
            result.order_by.return_value = result
            result.count.return_value = 2
            return result

        query = Mock()
        query.filter.side_effect = filtered
        return query

    def sign_in(self, role, status):
        self.app.dependency_overrides[get_current_firebase_user] = lambda: {"uid": "fixture-actor"}
        self.actor = SimpleNamespace(user_id=uuid4(), firebase_uid="fixture-actor", role=role, status=status)

    def writes(self):
        for path, identifier, create in self.catalog:
            yield "POST", path, create
            yield "PUT", f"{path}/{identifier}", {"title": "Modified fixture"}
            yield "DELETE", f"{path}/{identifier}", None
        target = self.rows[User].user_id
        yield "PUT", f"/admin/users/{target}/role?role=admin", None
        yield "PUT", f"/admin/users/{target}/status?status=disabled", None

    def assert_writes_rejected(self, status):
        for method, path, body in self.writes():
            with self.subTest(method=method, path=path):
                response = self.client.request(method, path, json=body)
                self.assertEqual(response.status_code, status, response.text)
        self.db.add.assert_not_called()
        self.db.commit.assert_not_called()

    def test_writes_require_sign_in(self):
        self.assert_writes_rejected(401)
        self.db.query.assert_not_called()

    def test_writes_require_active_admin_account(self):
        for role, status in (("student", "active"), ("admin", "blocked"), ("admin", "disabled")):
            with self.subTest(role=role, status=status):
                self.sign_in(role, status)
                self.assert_writes_rejected(403)
        self.actor = None
        self.assert_writes_rejected(403)

    def test_active_admin_can_write(self):
        self.sign_in("ADMIN", "ACTIVE")
        for method, path, body in self.writes():
            with self.subTest(method=method, path=path):
                response = self.client.request(method, path, json=body)
                self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.db.commit.call_count, 11)
        for model in (Career, RoadmapStage, LearningResource):
            self.assertEqual(self.rows[model].title, "Modified fixture")
            self.assertFalse(self.rows[model].status)
        self.assertEqual(self.rows[User].role, "admin")
        self.assertEqual(self.rows[User].status, "disabled")

    def test_public_catalog_reads_still_work_without_a_token(self):
        career_id = self.rows[Career].career_id
        for path in ("/careers", f"/careers/{career_id}", f"/roadmaps/{career_id}", "/resources"):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200, response.text)
