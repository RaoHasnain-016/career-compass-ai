"""Exercise the recommendation ranking opt-in through the HTTP boundary."""

import os
import unittest
from datetime import datetime, timezone
from unittest.mock import Mock, call, patch
from uuid import uuid4

import firebase_admin
from fastapi import FastAPI
from fastapi.testclient import TestClient

with (
    patch.dict(os.environ, {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.routes import recommendation_routes as routes


class RecommendationRankingApiTests(unittest.TestCase):
    def setUp(self):
        user_id = uuid4()
        self.user_id = user_id
        self.profile = routes.StudentProfile(user_id=user_id)
        self.rows = []
        for title, score, field in [("Software Engineer", 70.5, "Technology"), ("IT Support Technician", 55, "Technology")]:
            career = routes.Career(career_id=uuid4(), title=title, status=True, field=field)
            self.rows.append(routes.Recommendation(
                recommendation_id=uuid4(), career=career, career_id=career.career_id,
                user_id=user_id, match_score=score, eligibility_status="eligible",
            ))

        self.db = Mock()
        recommendations = Mock()
        recommendations.join.return_value.options.return_value.filter.return_value.order_by.return_value.all.return_value = self.rows
        profile = Mock()
        profile.filter.return_value.first.return_value = self.profile
        preferences = Mock()
        self.preference_filter = preferences.select_from.return_value.join.return_value.filter
        self.preference_filter.return_value.all.return_value = []
        feedback = Mock()
        self.feedback_filter = feedback.filter
        self.feedback_filter.return_value.all.return_value = []
        queries = {
            (routes.Recommendation,): recommendations,
            (routes.StudentProfile,): profile,
            (routes.SavedCareer.career_id, routes.Career.field): preferences,
            (routes.RecommendationFeedback.career_id, routes.RecommendationFeedback.feedback): feedback,
        }
        self.db.query.side_effect = lambda *entities: queries[entities]

        app = FastAPI()
        app.include_router(routes.router)
        app.dependency_overrides[routes.get_db] = lambda: self.db
        app.dependency_overrides[routes.get_current_firebase_user] = lambda: {"uid": "test-student"}
        self.enterContext(patch.object(routes, "get_current_db_user", return_value=Mock(user_id=user_id)))
        self.model_configured = self.enterContext(patch.object(routes, "ranker_configured", return_value=True))
        self.model = self.enterContext(patch.object(routes, "rank_recommendations"))
        self.client = self.enterContext(TestClient(app))

    def test_default_keeps_rule_order_when_model_is_configured(self):
        response = self.client.get("/recommendations/me")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["model_ranking_available"])
        self.assertEqual(payload["ranking_source"], "rules")
        self.assertEqual(payload["match_status"]["state"], "available")
        self.assertEqual(response.headers["cache-control"], "private, no-store")
        self.assertEqual([row["match_score"] for row in payload["recommendations"]], [70.5, 55])
        self.assertTrue(all("model_rank" not in row for row in payload["recommendations"]))
        self.model.assert_not_called()
        self.assertEqual(self.db.query.call_args_list, [
            call(routes.StudentProfile),
            call(routes.Recommendation),
            call(routes.RecommendationFeedback.career_id, routes.RecommendationFeedback.feedback),
        ])

    def test_matric_uses_study_pathways_even_if_old_occupations_exist(self):
        self.profile.academic_level = "Matric"
        for result in (
            self.client.get("/recommendations/me?ranking=model"),
            self.client.post("/recommendations/generate"),
        ):
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json()["recommendations"], [])
            self.assertEqual(result.json()["discovery_path"], "/career-discovery?view=matches")
            self.assertEqual(result.json()["match_status"], {"state": "study_pathways"})
        self.assertEqual(self.db.query.call_args_list, [call(routes.StudentProfile), call(routes.StudentProfile)])
        self.model.assert_not_called()
        self.db.commit.assert_not_called()

    def test_health_profile_filters_stale_software_matches_and_selection(self):
        self.profile.academic_level = "Undergraduate"
        self.profile.study_preference = "Career direction: Health & Science"
        self.profile.selected_career_id = self.rows[0].career_id
        self.db.scalar.side_effect = [self.rows[0].career_id, self.rows[0].career]
        result = self.client.get("/recommendations/me")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["recommendations"], [])
        self.assertFalse(result.json()["match_status"]["active_career_relevant"])

    def test_assessment_is_student_only_and_keeps_profile_preferences(self):
        profile = self.profile
        profile.academic_level = "Matric"
        profile.study_preference = "Video learning | Career direction: Health & Science"
        self.db.scalar.return_value = profile
        with patch.object(routes, "get_current_db_user", return_value=Mock(role="admin", status="active")):
            self.assertEqual(self.client.get("/recommendations/assessment").status_code, 403)
            self.assertEqual(self.client.put("/recommendations/assessment", json={"reset": True}).status_code, 403)
        with patch.object(routes, "get_current_db_user", return_value=Mock(role="student", status="active")):
            response = self.client.get("/recommendations/assessment")
            self.assertEqual(response.headers["cache-control"], "private, no-store")
            self.assertEqual(response.json()["question"]["id"], "focus")
            data = self.client.put("/recommendations/assessment", json={"question_id": "focus", "choice": "health"})
            self.assertEqual(data.json()["question"]["id"], "approach")
            self.assertTrue(profile.study_preference.startswith("Video learning | Career direction: Health & Science"))
            invalid = self.client.put("/recommendations/assessment", json={"question_id": "focus", "choice": "computing"})
            self.assertEqual(invalid.status_code, 422)
            self.assertEqual(self.client.put("/recommendations/assessment", json={"reset": True}).json()["answered"], 0)
            self.assertEqual(profile.study_preference, "Video learning | Career direction: Health & Science")

    def test_saved_profile_without_rows_reports_never_calculated(self):
        self.rows.clear()
        self.profile.academic_level = "Bachelor"
        self.profile.favorite_subjects = ["Computer Science"]
        self.profile.interests = ["   "]
        self.db.scalar.return_value = uuid4()
        result = self.client.get("/recommendations/me")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["recommendations"], [])
        self.assertEqual(result.json()["match_status"], {
            "state": "awaiting_calculation", "missing_inputs": ["interests", "skills", "marks_cgpa"],
        })

    def test_empty_active_catalog_is_distinct_from_an_uncalculated_profile(self):
        self.rows.clear()
        self.profile.academic_level = "Diploma"
        self.db.scalar.return_value = None
        result = self.client.get("/recommendations/me")
        self.assertEqual(result.json()["match_status"]["state"], "catalog_empty")

    def test_missing_profile_requires_profile_before_calculation(self):
        self.rows.clear()
        self.db.query(routes.StudentProfile).filter.return_value.first.return_value = None
        result = self.client.get("/recommendations/me")
        self.assertEqual(result.json()["match_status"], {"state": "profile_required"})
        self.db.scalar.assert_not_called()

    def test_generation_commits_and_returns_the_calculated_match(self):
        self.profile.academic_level = "Diploma"
        self.profile.marks_cgpa = 80
        self.profile.favorite_subjects = ["Mathematics"]
        self.profile.interests = ["Software"]
        self.profile.skills = ["Python"]
        career = self.rows[0].career
        career.required_education = "Diploma"
        career.minimum_marks = 70
        career.required_subjects = ["Mathematics"]
        career.required_skills = ["Python"]
        career.related_interests = ["Software"]
        catalog_query = Mock()
        catalog_query.filter.return_value.all.return_value = [career]
        existing_query = self.db.query.side_effect

        def query(*entities):
            if len(entities) == 1 and entities[0] is routes.Career:
                return catalog_query
            return existing_query(*entities)

        self.db.query.side_effect = query

        def preserve_created_values(row):
            if isinstance(row, routes.Recommendation):
                row.recommendation_id = uuid4()
                row.career = career
                row.created_at = datetime(2026, 12, 3, tzinfo=timezone.utc)

        self.db.add.side_effect = preserve_created_values
        result = self.client.post("/recommendations/generate")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["match_status"], {
            "state": "available", "generated_at": "2026-12-03T00:00:00+00:00",
        })
        self.assertEqual(result.json()["recommendations"][0]["match_score"], 90)
        self.db.commit.assert_called_once()

    def test_opt_in_preserves_scores_and_adds_model_rank(self):
        self.model.return_value = (list(reversed(self.rows)), "trained")
        response = self.client.get("/recommendations/me?ranking=model")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["ranking_source"], "trained")
        self.assertEqual([(row["model_rank"], row["match_score"]) for row in payload["recommendations"]], [(1, 55), (2, 70.5)])
        self.model.assert_called_once_with(self.profile, self.rows)
        self.db.commit.assert_not_called()

    def test_opt_in_falls_back_without_configuration(self):
        self.model_configured.return_value = False
        response = self.client.get("/recommendations/me?ranking=model")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertFalse(payload["model_ranking_available"])
        self.assertEqual(payload["ranking_source"], "rules")
        self.model.assert_not_called()

    def test_configured_but_unusable_model_preserves_rule_order(self):
        self.model.return_value = (self.rows, "rules")
        response = self.client.get("/recommendations/me?ranking=model")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["ranking_source"], "rules")
        self.assertEqual([row["match_score"] for row in payload["recommendations"]], [70.5, 55])
        self.assertTrue(all("model_rank" not in row for row in payload["recommendations"]))

    def test_personalized_order_uses_only_authenticated_students_bookmarks(self):
        self.rows[1].match_score = 68
        self.preference_filter.return_value.all.return_value = [(self.rows[1].career_id, " Technology ")]
        response = self.client.get("/recommendations/me?ranking=personalized")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["ranking_source"], "personalized")
        self.assertEqual([row["match_score"] for row in payload["recommendations"]], [68, 70.5])
        self.assertEqual([row["personalization_reason"] for row in payload["recommendations"]], ["saved_career", "saved_field"])
        owner_filter, active_filter = self.preference_filter.call_args.args
        self.assertTrue(owner_filter.compare(routes.SavedCareer.user_id == self.user_id))
        self.assertTrue(active_filter.compare(routes.Career.status.is_(True)))
        self.model.assert_not_called()
        self.db.commit.assert_not_called()

        self.preference_filter.return_value.all.return_value = []
        refreshed = self.client.get("/recommendations/me?ranking=personalized").json()
        self.assertEqual(refreshed["ranking_source"], "rules")
        self.assertEqual([row["match_score"] for row in refreshed["recommendations"]], [70.5, 68])

    def test_aspirational_bookmark_does_not_override_eligibility(self):
        self.rows[0].eligibility_status = "foundation_stage"
        self.preference_filter.return_value.all.return_value = [(self.rows[0].career_id, "Technology")]
        response = self.client.get("/recommendations/me?ranking=personalized")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["ranking_source"], "personalized")
        self.assertEqual([row["match_score"] for row in payload["recommendations"]], [55, 70.5])
        self.assertEqual(payload["recommendations"][0]["personalization_reason"], "saved_field")
        self.assertNotIn("personalization_reason", payload["recommendations"][1])

    def test_feedback_adapts_only_personalized_order_and_keeps_rule_evidence(self):
        self.rows[1].match_score = 66
        self.feedback_filter.return_value.all.return_value = [(self.rows[1].career_id, "helpful")]
        standard = self.client.get("/recommendations/me").json()
        self.assertEqual([row["match_score"] for row in standard["recommendations"]], [70.5, 66])
        self.assertEqual([row["feedback"] for row in standard["recommendations"]], [None, "helpful"])
        self.assertEqual(standard["ranking_source"], "rules")
        self.model.return_value = (self.rows, "trained")
        trained = self.client.get("/recommendations/me?ranking=model").json()
        self.assertEqual(trained["ranking_source"], "trained")
        self.assertEqual([row["feedback"] for row in trained["recommendations"]], [None, "helpful"])

        personalized = self.client.get("/recommendations/me?ranking=personalized").json()
        self.assertEqual(personalized["ranking_source"], "personalized")
        self.assertEqual([row["match_score"] for row in personalized["recommendations"]], [66, 70.5])
        self.assertEqual(
            [row["personalization_reason"] for row in personalized["recommendations"]],
            ["feedback_helpful", "feedback_field_helpful"],
        )
        self.assertTrue(self.feedback_filter.call_args.args[0].compare(
            routes.RecommendationFeedback.user_id == self.user_id,
        ))

    def test_feedback_respects_eligibility_and_direct_rating_over_bookmark(self):
        primary, alternative = self.rows
        alternative.match_score = 68
        self.preference_filter.return_value.all.return_value = [(primary.career_id, "Technology")]
        self.feedback_filter.return_value.all.return_value = [(primary.career_id, "less_relevant")]
        payload = self.client.get("/recommendations/me?ranking=personalized").json()
        self.assertEqual([row["match_score"] for row in payload["recommendations"]], [68, 70.5])
        self.assertEqual(
            [row["personalization_reason"] for row in payload["recommendations"]],
            ["feedback_field_less_relevant", "feedback_less_relevant"],
        )

        alternative.eligibility_status = "foundation_stage"
        self.feedback_filter.return_value.all.return_value = [(alternative.career_id, "helpful")]
        payload = self.client.get("/recommendations/me?ranking=personalized").json()
        self.assertEqual([row["match_score"] for row in payload["recommendations"]], [70.5, 68])
        self.assertEqual(payload["recommendations"][1]["feedback"], "helpful")
        self.assertNotIn("personalization_reason", payload["recommendations"][1])
