"""Student-update relevance and authenticated API checks with isolated test data."""

from datetime import datetime, timedelta, timezone
import os
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

import firebase_admin
from fastapi import FastAPI, Header
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

with (
    patch.dict(os.environ, {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.database import Base
    from app.models import (
        EducationOpportunity, EducationSource, LearningCourse, LearningState, NotificationEvent, SavedEducationOpportunity, StudentUpdate,
        StudentUpdatePreferences, StudentUpdateRead, User,
    )
    from app.routes import education_admin_routes, student_update_routes
    from app.services import education_maintenance, education_updates_service
    from app.services.student_updates_service import (
        UpdateAudience, academic_fields, education_stage, load_audience, news_matches, record_student_update,
    )
    from app.utils.auth_dependency import get_current_firebase_user


class RelevanceTests(unittest.TestCase):
    def test_stage_labels_do_not_confuse_diploma_and_secondary(self):
        for value, expected in {
            "Matric": "school", "Secondary (Class 9–10)": "school",
            "Intermediate": "senior_secondary", "High School Senior": "senior_secondary",
            "Diploma / DAE": "diploma", "Post-secondary vocational certificate": "diploma",
            "Bachelor": "undergraduate", "Postgraduate": "postgraduate",
        }.items():
            with self.subTest(level=value):
                self.assertEqual(education_stage(value), expected)

    def test_department_labels_resolve_to_specific_fields(self):
        self.assertEqual(academic_fields("Computer Science"), ["technology"])
        self.assertEqual(academic_fields("Civil Technology"), ["engineering"])
        self.assertEqual(academic_fields("Health & Science"), ["health", "science"])

    def test_postgraduate_news_only_reaches_eligible_department_and_country(self):
        item = {"fields": ["health"], "stages": ["postgraduate"], "country": "Pakistan"}
        self.assertTrue(news_matches(item, UpdateAudience("postgraduate", "Pakistan", ("health",))))
        for stage in ("school", "diploma", "undergraduate", "exploring"):
            with self.subTest(stage=stage):
                self.assertFalse(news_matches(item, UpdateAudience(stage, "Pakistan", ("health",))))
        self.assertFalse(news_matches(item, UpdateAudience("postgraduate", "Canada", ("health",))))
        self.assertFalse(news_matches(item, UpdateAudience("postgraduate", "Pakistan", ("business",))))

    def test_occupational_research_can_match_as_attributed_foreign_news(self):
        article = {"fields": ["technology"], "stages": [], "country": "United States", "source": "O*NET"}
        self.assertTrue(news_matches(article, UpdateAudience("diploma", "Pakistan", ("technology",))))
        self.assertFalse(news_matches({**article, "fields": []}, UpdateAudience("diploma", "Pakistan", ("technology",))))

    def test_general_admission_announcement_needs_matching_stage_and_country(self):
        article = {"fields": [], "stages": ["undergraduate"], "country": "Pakistan"}
        self.assertTrue(news_matches(article, UpdateAudience("undergraduate", "Pakistan")))
        self.assertFalse(news_matches(article, UpdateAudience("diploma", "Pakistan", ("technology",))))
        self.assertFalse(news_matches(article, UpdateAudience("undergraduate", "Canada", ("technology",))))
        self.assertFalse(news_matches({**article, "country": None}, UpdateAudience("undergraduate", "Pakistan", ("technology",))))

    def test_active_career_excludes_saved_and_recommended_fields(self):
        db = Mock()
        db.scalar.return_value = SimpleNamespace(
            selected_career_id=uuid4(), academic_level="Diploma / DAE", country="Pakistan",
            study_preference="Career direction: Business | Education stream: Commerce",
        )
        db.execute.return_value.one_or_none.return_value = ("Cybersecurity Analyst", "Technology")

        audience = load_audience(db, uuid4())

        self.assertEqual(audience, UpdateAudience("diploma", "Pakistan", ("technology",), "Cybersecurity Analyst",
                                                 education_interests=("business",)))
        db.scalars.assert_not_called()

    def test_inactive_selection_restores_profile_and_saved_career_fallback(self):
        db = Mock()
        db.scalar.return_value = SimpleNamespace(
            selected_career_id=uuid4(), academic_level="Bachelor", country=None,
            study_preference="Country: Pakistan | Career direction: Law",
        )
        db.execute.return_value.one_or_none.return_value = None
        db.scalars.side_effect = [["Technology"], ["Business"]]

        self.assertEqual(
            load_audience(db, uuid4()),
            UpdateAudience("undergraduate", "Pakistan", ("law", "technology", "business")),
        )

    def test_occupation_specific_news_distinguishes_careers_within_one_field(self):
        article = {"fields": ["technology"], "country": "Pakistan", "stages": []}
        audience = UpdateAudience("diploma", "Pakistan", ("technology",), "Cybersecurity Analyst")

        self.assertTrue(news_matches({**article, "occupations": ["cybersecurity"]}, audience))
        self.assertTrue(news_matches(article, audience))
        self.assertFalse(news_matches({**article, "occupations": ["software"]}, audience))
        self.assertFalse(news_matches({**article, "occupations": ["cybersecurity"], "stages": ["postgraduate"]}, audience))
        self.assertFalse(news_matches({**article, "occupations": ["cybersecurity"], "stages": ["diploma"], "country": "UK"}, audience))


class InboxApiTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(self.engine.dispose)
        models = (
            User, StudentUpdate, StudentUpdateRead, EducationSource, EducationOpportunity, NotificationEvent,
            SavedEducationOpportunity, StudentUpdatePreferences, LearningCourse, LearningState,
        )
        Base.metadata.create_all(self.engine, tables=[model.__table__ for model in models])
        with self.engine.begin() as connection:
            education_updates_service.seed_education_sources(connection)
        sessions = sessionmaker(bind=self.engine)
        self.sessions = sessions
        self.student, self.other, self.admin = uuid4(), uuid4(), uuid4()
        with sessions.begin() as db:
            for uid, user_id, role in [("a", self.student, "student"), ("b", self.other, "Student"), ("staff", self.admin, "admin")]:
                db.add(User(user_id=user_id, firebase_uid=uid, full_name="Synthetic", email=f"{uid}@example.invalid", role=role))
            db.flush()
            record_student_update(db, self.student, category="profile", title="Student A private event", summary="Test event", url="/profile-setup")
            record_student_update(db, self.other, category="profile", title="Student B private event", summary="Test event", url="/profile-setup")

        app = FastAPI()
        app.include_router(student_update_routes.router)
        app.include_router(education_admin_routes.router)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.assertEqual(self.client.get("/student-updates/notifications").status_code, 401)

        async def fake_token(authorization: str = Header()):
            return {"uid": authorization}

        def test_db():
            with sessions() as db:
                yield db

        app.dependency_overrides[education_admin_routes.get_db] = test_db
        app.dependency_overrides[get_current_firebase_user] = fake_token
        self.enterContext(patch.object(student_update_routes, "SessionLocal", sessions))
        self.enterContext(patch.object(student_update_routes, "get_audience", return_value=UpdateAudience("diploma", "Pakistan", ("technology",))))
        self.enterContext(patch.object(education_updates_service, "load_audience",
                                      side_effect=lambda db, user_id: student_update_routes.get_audience(user_id)))
        self.enterContext(patch.object(student_update_routes, "get_career_news", new_callable=AsyncMock, return_value={
            "items": [], "status": "live", "checked_at": datetime.now(timezone.utc).isoformat(),
        }))

    def inbox(self, user):
        response = self.client.get("/student-updates/notifications", headers={"Authorization": user})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "private, no-store")
        return response.json()

    def test_inbox_is_private_and_mark_read_is_idempotent(self):
        a, b = self.inbox("a"), self.inbox("b")
        a_id = next(item["id"] for item in a["items"] if item["title"] == "Student A private event")
        b_id = next(item["id"] for item in b["items"] if item["title"] == "Student B private event")
        self.assertNotIn(b_id, {item["id"] for item in a["items"]})
        for _ in range(2):
            response = self.client.post("/student-updates/notifications/read", headers={"Authorization": "a"}, json={"ids": [a_id, b_id]})
            self.assertEqual(response.json(), {"unread_count": a["unread_count"] - 1, "read_ids": [a_id]})
        self.assertEqual(self.inbox("b")["unread_count"], b["unread_count"])
        self.assertTrue(next(item for item in self.inbox("a")["items"] if item["id"] == a_id)["read"])

    def test_inbox_selects_news_for_the_active_career_and_excludes_advanced_offers(self):
        audience = UpdateAudience("diploma", "Pakistan", ("technology",), "Cybersecurity Analyst")
        article = {
            "id": "security", "title": "Career news for cybersecurity analysts", "summary": "",
            "url": "https://www.onetcenter.org/whatsnew.html#technology",
            "source": "O*NET Resource Center", "published_at": datetime.now(timezone.utc).isoformat(),
            "country": "United States", "fields": ["technology"], "stages": [],
            "occupations": ["cybersecurity"],
        }
        articles = [
            article,
            {**article, "id": "software", "occupations": ["software"]},
            {**article, "id": "master", "country": "Pakistan", "stages": ["postgraduate"]},
        ]
        with (
            patch.object(student_update_routes, "get_audience", return_value=audience),
            patch.object(student_update_routes, "get_career_news", new_callable=AsyncMock,
                         return_value={"items": articles, "status": "live", "checked_at": None}),
        ):
            response = self.inbox("a")

        self.assertEqual(response["career_focus"], "Cybersecurity Analyst")
        self.assertEqual([item["id"] for item in response["items"] if item["id"].startswith("news:")], ["news:security"])

    def test_student_only_and_study_options_use_the_signed_in_profile(self):
        self.assertEqual(self.client.get("/student-updates/universities", headers={"Authorization": "staff"}).status_code, 403)
        with patch.object(student_update_routes, "get_university_suggestions", new_callable=AsyncMock, return_value={"stage": "diploma"}) as lookup:
            response = self.client.get("/student-updates/universities?stage=postgraduate", headers={"Authorization": "a"})
        self.assertEqual(response.json(), {
            "stage": "diploma", "profile_country": "Pakistan", "profile_field": "technology",
            "admissions_updates": [], "admissions_status": "live",
        })
        lookup.assert_awaited_once_with(country="Pakistan", field="technology", stage="diploma")

    def test_roadmap_check_creates_one_private_notice_for_an_active_milestone(self):
        career_id, stage_id, hidden_id = uuid4(), uuid4(), uuid4()
        with self.engine.begin() as connection:
            connection.execute(text("CREATE TABLE careers (career_id CHAR(32), status BOOLEAN)"))
            connection.execute(text("CREATE TABLE roadmap_stages (stage_id CHAR(32), career_id CHAR(32), title TEXT, status BOOLEAN)"))
            connection.execute(text("INSERT INTO careers VALUES (:id, 1)"), {"id": career_id.hex})
            connection.execute(text("INSERT INTO roadmap_stages VALUES (:id, :career, :title, :status)"), [
                {"id": stage_id.hex, "career": career_id.hex, "title": "Build a basic portfolio", "status": True},
                {"id": hidden_id.hex, "career": career_id.hex, "title": "Archived milestone", "status": False},
            ])
        resource = f"/student-updates/notifications/roadmap/{stage_id}"
        owner = {"Authorization": "a"}
        self.assertEqual(self.client.put(resource, headers={"Authorization": "staff"}).status_code, 403)
        self.assertEqual(self.client.put(f"/student-updates/notifications/roadmap/{hidden_id}", headers=owner).status_code, 404)
        self.assertEqual(self.client.put(resource, headers=owner).status_code, 204)
        self.assertEqual(self.client.put(resource, headers=owner).status_code, 204)
        notices = [row for row in self.inbox("a")["items"] if row["category"] == "roadmap"]
        self.assertEqual(len(notices), 1)
        self.assertEqual(notices[0]["url"], f"/roadmap-stage?careerId={career_id}&stageId={stage_id}")
        self.assertFalse(any(row["category"] == "roadmap" for row in self.inbox("b")["items"]))

    def test_archive_hides_item_privately_and_restore_marks_read(self):
        item = next(item for item in self.inbox("a")["items"] if item["category"] == "profile")
        path = f"/student-updates/notifications/archive/{item['id']}"
        a, b = {"Authorization": "a"}, {"Authorization": "b"}
        self.assertEqual(self.client.put(path, headers=b).status_code, 404)
        self.assertEqual(self.client.put(path, headers=a).json(), {"archived": True})
        self.assertEqual(self.client.put(path, headers=a).json(), {"archived": True})
        self.assertNotIn(item["id"], {row["id"] for row in self.inbox("a")["items"]})
        history = "/student-updates/notifications/history"
        self.assertEqual(self.client.get(history, headers=b).json()["items"], [])
        self.assertEqual(self.client.get(history, headers=a).json()["items"][0]["id"], item["id"])
        self.assertEqual(self.client.delete(path, headers=b).status_code, 404)
        self.assertEqual(self.client.delete(path, headers=a).json(), {"archived": False})
        self.assertTrue(next(row for row in self.inbox("a")["items"] if row["id"] == item["id"])["read"])

    def test_education_feed_requires_verified_matching_active_items_and_saves_privately(self):
        now = datetime.now(timezone.utc)
        day = now.astimezone(education_updates_service.ZoneInfo("Asia/Karachi")).date()
        ids = {}
        with self.sessions.begin() as db:
            for slug, levels, status, deadline, verified in [
                ("visible", ["diploma"], "published", day + timedelta(days=3), now),
                ("postgraduate", ["postgraduate"], "published", None, now),
                ("expired", ["diploma"], "published", day - timedelta(days=1), now),
                ("draft", ["diploma"], "draft", None, now),
                ("stale", ["diploma"], "published", None, now - timedelta(days=31)),
            ]:
                row = EducationOpportunity(
                    opportunity_id=uuid4(), source_id="hec-announcements", url=f"https://www.hec.gov.pk/fyp-test/{slug}",
                    title=slug, summary="Synthetic test announcement", category="scholarship",
                    academic_levels=levels, fields=["technology"], country="Pakistan", published_at=now,
                    deadline=deadline, status=status, last_verified_at=verified,
                )
                db.add(row)
                ids[slug] = str(row.opportunity_id)

        a, b = {"Authorization": "a"}, {"Authorization": "b"}
        path = "/student-updates/education"
        response = self.client.get(f"{path}?category=scholarship", headers=a)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual([row["id"] for row in response.json()["items"]], [ids["visible"]])
        self.assertEqual(self.client.get(f"{path}/{ids['postgraduate']}", headers=a).status_code, 404)
        self.assertEqual(self.client.get(f"{path}/{ids['visible']}", headers=a).status_code, 200)
        self.assertEqual(self.client.put(f"{path}/{ids['visible']}/saved", headers=a).status_code, 200)
        self.assertEqual(len(self.client.get(f"{path}?saved=true", headers=a).json()["items"]), 1)
        self.assertEqual(self.client.get(f"{path}?saved=true", headers=b).json()["items"], [])
        prefs = "/student-updates/notifications/preferences"
        timezone_settings = {"disabled_categories": [], "reminder_days": [3], "timezone": "Asia/Karachi"}
        self.assertEqual(self.client.put(prefs, headers=a, json=timezone_settings).status_code, 200)
        self.assertTrue(any(row["id"].startswith("deadline:") for row in self.inbox("a")["items"]))

        payload = {"disabled_categories": ["deadline", "profile"], "reminder_days": [3], "timezone": "Asia/Karachi"}
        self.assertEqual(self.client.put(prefs, headers=a, json=payload).json(), payload)
        self.assertEqual(self.client.put(prefs, headers=a, json={**payload, "timezone": "Local Imaginary"}).status_code, 422)
        self.assertEqual(self.client.get(prefs, headers=b).json()["disabled_categories"], [])
        self.assertFalse(any(row["category"] in {"application_deadline", "profile"} for row in self.inbox("a")["items"]))

    def test_admin_approval_source_deduplication_and_broken_link_workflow(self):
        endpoint = "/admin/education-content"
        self.assertEqual(self.client.get(f"{endpoint}/sources", headers={"Authorization": "a"}).status_code, 403)
        staff = {"Authorization": "staff"}
        sources = self.client.get(f"{endpoint}/sources", headers=staff)
        self.assertEqual(len(sources.json()["items"]), 4)
        payload = {
            "source_id": "hec-announcements", "url": "https://www.hec.gov.pk/tests/notice?utm_source=fixture",
            "title": "Synthetic diploma opportunity", "summary": "Synthetic announcement", "category": "internship",
            "country": "Pakistan", "academic_levels": ["diploma"], "fields": ["technology"],
        }
        bad_source = self.client.post(f"{endpoint}/announcements", headers=staff, json={**payload, "url": "https://example.invalid/"})
        self.assertEqual(bad_source.status_code, 422)
        unregistered_application = self.client.post(f"{endpoint}/announcements", headers=staff, json={
            **payload, "application_url": "https://example.invalid/apply",
        })
        self.assertEqual(unregistered_application.status_code, 422)
        application_url = "https://www.hec.gov.pk/tests/apply"
        payload["application_url"] = application_url + "?utm_source=fixture"
        created = self.client.post(f"{endpoint}/announcements", headers=staff, json=payload)
        self.assertEqual(created.status_code, 201, created.text)
        opportunity_id = created.json()["id"]
        self.assertEqual(self.client.post(f"{endpoint}/announcements", headers=staff, json={
            **payload, "url": "https://www.hec.gov.pk/tests/notice",
        }).status_code, 409)
        detail = f"/student-updates/education/{opportunity_id}"
        student = {"Authorization": "a"}
        self.assertEqual(self.client.get(detail, headers=student).status_code, 404)
        target = f"{endpoint}/announcements/{opportunity_id}/review"
        self.assertEqual(self.client.post(target, headers=staff, json={"action": "publish", "note": "Reviewed synthetic fixture"}).status_code, 200)
        public_notice = self.client.get(detail, headers=student).json()
        self.assertEqual(public_notice["verification_status"], "verified")
        self.assertEqual(public_notice["application_url"], application_url)
        self.assertEqual(self.client.post(target, headers=staff, json={"action": "mark_broken", "note": "Original unavailable in fixture"}).status_code, 200)
        self.assertEqual(self.client.get(detail, headers=student).status_code, 404)

    def test_education_filters_combine_location_host_and_inclusive_deadlines_without_network(self):
        now = datetime.now(timezone.utc)
        first = now.date() + timedelta(days=10)
        second = first + timedelta(days=5)
        expected = uuid4()
        with self.sessions.begin() as db:
            for item_id, slug, location, organization, deadline in [
                (expected, "included", "Lahore", "Synthetic University", first),
                (uuid4(), "later", "Lahore", "Synthetic University", second),
                (uuid4(), "different-city", "Sydney", "Synthetic University", first),
                (uuid4(), "other-host", "Lahore", "Another university", first),
                (uuid4(), "no-deadline", "Lahore", "Synthetic University", None),
            ]:
                db.add(EducationOpportunity(
                    opportunity_id=item_id, source_id="hec-announcements", url=f"https://www.hec.gov.pk/fixtures/{slug}",
                    title=slug, summary="Test notice", category="scholarship", status="published",
                    academic_levels=["diploma"], fields=["technology"], country="Pakistan", location=location,
                    organization=organization, deadline=deadline, published_at=now, last_verified_at=now,
                ))
            db.get(EducationSource, "hec-announcements").sync_state = {"status": "live", "last_success_at": now.isoformat()}

        path = "/student-updates/education"
        headers = {"Authorization": "a"}
        filters = {"location": "lahore", "university": "Synthetic University", "deadline_from": first, "deadline_to": first}
        with patch.object(student_update_routes, "get_career_news", new=AsyncMock(side_effect=AssertionError("List must not fetch providers"))):
            response = self.client.get(path, headers=headers, params=filters)
        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()
        self.assertEqual(result["source_status"], "live")
        self.assertEqual(result["total"], 1)
        self.assertEqual([item["id"] for item in result["items"]], [str(expected)])
        self.assertEqual(self.client.get(path, headers=headers, params={**filters, "deadline_from": second}).status_code, 422)
        deadlines = self.client.get(path, headers=headers, params={
            "location": "Lahore", "university": "Synthetic University", "sort": "deadline",
        }).json()
        self.assertEqual([item["deadline"] for item in deadlines["items"]], [first.isoformat(), second.isoformat()])

    def test_admin_manual_education_refresh_shares_the_durable_scheduler(self):
        now = datetime.now(timezone.utc)
        fixture = {
            "sources": [{"name": education_updates_service.HEC_NAME, "checked_at": now.isoformat(), "status": "live"}],
            "items": [{
                "title": "Example current admission notice", "source": education_updates_service.HEC_NAME,
                "url": "https://www.hec.gov.pk/english/HECAnnouncements/Pages/SchedulerFixture.aspx",
                "published_at": now.isoformat(), "stages": ["diploma"], "fields": ["technology"],
            }],
        }
        prefix = "/admin/education-content"
        staff = {"Authorization": "staff"}
        with (
            patch.object(education_maintenance, "SessionLocal", new=self.sessions),
            patch.object(education_maintenance, "get_career_news", new=AsyncMock(return_value=fixture)) as loader,
        ):
            self.assertEqual(self.client.post(f"{prefix}/refresh-hec", headers={"Authorization": "a"}).status_code, 403)
            receipt = self.client.post(f"{prefix}/refresh-hec", headers=staff)
            self.assertEqual(receipt.status_code, 200, receipt.text)
            self.assertEqual(receipt.json()["sync"]["counts"]["added"], 1)
            repeated = self.client.post(f"{prefix}/refresh-hec", headers=staff)
            self.assertFalse(repeated.json()["attempted"])
            self.assertEqual(loader.await_count, 1)
        sources = self.client.get(f"{prefix}/sources", headers=staff).json()["items"]
        automated = next(item for item in sources if item["id"] == "hec-announcements")
        self.assertEqual(automated["sync"]["status"], "live")

    def test_completion_notifications_are_visible_only_to_the_learner(self):
        with self.sessions.begin() as db:
            db.add(LearningCourse(id="synthetic-course", source_url="https://example.invalid/course",
                                  content={"title": "Synthetic course"}, provenance="curated",
                                  publication_status="published", verification_status="verified"))
            db.flush()
            db.add(LearningState(user_id=self.student, course_id="synthetic-course", first_completed_at=datetime.now(timezone.utc)))
        notice = next(item for item in self.inbox("a")["items"] if item["category"] == "learning")
        self.assertEqual(notice["url"], "/learning/item/synthetic-course")
        self.assertFalse(any(item["category"] == "learning" for item in self.inbox("b")["items"]))

    def test_new_lesson_notice_requires_verified_publication_and_prior_study(self):
        now = datetime.now(timezone.utc)
        release = (now - timedelta(days=1)).isoformat()
        with self.sessions.begin() as db:
            db.add(LearningCourse(
                id="synthetic-course", source_url="https://example.invalid/course",
                provenance="manual", publication_status="published", verification_status="reviewed",
                content={"title": "Synthetic course", "latest_lesson_publication": release,
                         "lesson_publication": {"intro": None, "new": release, "removed": release},
                         "lessons": [{"id": "intro", "title": "Introduction"}, {"id": "new", "title": "New published lesson"}]},
            ))
            db.flush()
            db.add_all([
                LearningState(user_id=self.student, course_id="synthetic-course", last_lesson_id="intro",
                              last_accessed_at=now, activity_days=[(now - timedelta(days=2)).date().isoformat()]),
                LearningState(user_id=self.other, course_id="synthetic-course", last_lesson_id="intro", last_accessed_at=now),
            ])
        notices = [item for item in self.inbox("a")["items"] if item["id"].startswith("learning:lesson:")]
        self.assertEqual([(row["summary"], row["url"]) for row in notices], [
            ("New published lesson", "/learning/item/synthetic-course?lesson=new"),
        ])
        self.assertFalse(any(row["id"].startswith("learning:lesson:") for row in self.inbox("b")["items"]))
        with self.sessions.begin() as db:
            db.get(LearningCourse, "synthetic-course").publication_status = "draft"
        self.assertFalse(any(row["id"].startswith("learning:lesson:") for row in self.inbox("a")["items"]))

    def test_hec_import_never_uses_listing_expiry_for_deadline_or_overrides_rejection(self):
        now = datetime.now(timezone.utc)
        refresh = education_updates_service.import_hec_updates
        url = "https://www.hec.gov.pk/english/HECAnnouncements/Pages/Synthetic.aspx"
        feed = {
            "sources": [{"name": education_updates_service.HEC_NAME, "checked_at": now.isoformat(), "status": "stale"}],
            "items": [{
                "title": "Synthetic undergraduate scholarship", "summary": "Fixture", "url": url,
                "source": education_updates_service.HEC_NAME, "stages": ["diploma"],
                "published_at": (now - timedelta(days=2)).isoformat(),
                "expires_at": (now + timedelta(days=3)).isoformat(),
            }],
        }
        with self.sessions() as db:
            self.assertEqual(refresh(db, feed, now=now), 0)
            feed["sources"][0]["status"] = "live"
            self.assertEqual(refresh(db, feed, now=now), 1)
            stored = db.query(EducationOpportunity).filter_by(url=url).one()
            self.assertIsNone(stored.deadline)
            self.assertEqual(education_updates_service.utc_datetime(stored.expires_at), now + timedelta(days=1))
            stored.status = "rejected"
            stored.verification_note = "Reviewed synthetic rejection"
            db.commit()
            newer_check = now + timedelta(minutes=5)
            feed["sources"][0]["checked_at"] = newer_check.isoformat()
            refresh(db, feed, now=newer_check)
            self.assertEqual(db.query(EducationOpportunity).filter_by(url=url).one().status, "rejected")
