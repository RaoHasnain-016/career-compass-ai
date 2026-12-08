"""Pure unit tests for recommendation scoring and the admin role guard.

Run from backend with: python -m unittest discover -s tests -v
These tests use simple in-memory objects only; no database, Firebase, or
external provider is contacted.
"""

from types import SimpleNamespace
import unittest
from unittest.mock import patch

import firebase_admin
from fastapi import HTTPException

with (
    patch.dict("os.environ", {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.routes.admin_routes import require_admin
from app.services.recommendation_service import (
    calculate_academic_score,
    calculate_percentage_match,
    generate_recommendation_analysis,
)


class RecommendationScoringTests(unittest.TestCase):
    def profile(self, **overrides):
        data = {
            "academic_level": "Intermediate",
            "marks_cgpa": 80,
            "interests": [" Technology ", "Design"],
            "skills": ["Python", "Communication"],
            "favorite_subjects": ["Mathematics"],
            "study_preference": "online practical",
            "country": "Pakistan",
        }
        data.update(overrides)
        return SimpleNamespace(**data)

    def career(self, **overrides):
        data = {
            "title": "Software Engineer",
            "field": "Technology",
            "minimum_marks": 70,
            "related_interests": ["technology", "science"],
            "required_skills": ["python", "SQL"],
            "required_subjects": ["mathematics", "physics"],
            "required_education": "Intermediate",
            "difficulty_level": "moderate",
        }
        data.update(overrides)
        return SimpleNamespace(**data)

    def test_weighted_score_normalizes_case_and_whitespace(self):
        analysis = generate_recommendation_analysis(self.profile(), self.career())

        # 20 academic + 12.5 interests + 12.5 skills + 10 subjects + 10 preference.
        self.assertEqual(analysis["score"], 65.0)
        self.assertEqual(analysis["confidence_level"], "Strong Match")
        self.assertEqual(analysis["eligibility_status"], "eligible")
        self.assertEqual(analysis["matched_interests"], ["technology"])
        self.assertEqual(analysis["missing_skills"], ["sql"])

    def test_foundation_stage_caps_academic_component(self):
        score, status = calculate_academic_score(
            self.profile(academic_level="Matric", marks_cgpa=90), self.career()
        )

        self.assertEqual(score, 9.0)
        self.assertEqual(status, "foundation_stage")

    def test_diploma_stage_is_not_immediately_eligible_for_bachelor_only_path(self):
        score, status = calculate_academic_score(
            self.profile(academic_level="Diploma / DAE", marks_cgpa=80),
            self.career(required_education="Bachelor degree"),
        )

        self.assertEqual(score, 8.0)
        self.assertEqual(status, "foundation_stage")

    def test_matric_student_sees_training_requirements_before_professional_paths(self):
        profile = self.profile(academic_level="Matric", marks_cgpa=90)
        for requirement in (
            "Electrical diploma, DAE, or vocational certificate",
            "An accredited architecture programme and local licensing",
        ):
            with self.subTest(requirement=requirement):
                analysis = generate_recommendation_analysis(profile, self.career(required_education=requirement))
                self.assertEqual(analysis["eligibility_status"], "foundation_stage")
                self.assertIn("next senior-secondary pathway", analysis["explanation"])

    def test_empty_career_requirements_do_not_create_a_match(self):
        percentage, matched, missing = calculate_percentage_match(["Python"], [])

        self.assertEqual(percentage, 0)
        self.assertEqual(matched, [])
        self.assertEqual(missing, [])

    def test_gpa_is_normalized_before_academic_eligibility(self):
        profile = self.profile(
            marks_cgpa=3.5,
            study_preference="online practical | Academic scale: GPA out of 4",
        )
        score, status = calculate_academic_score(profile, self.career(minimum_marks=80))

        self.assertEqual(score, 20)
        self.assertEqual(status, "eligible")

    def test_equivalent_subject_and_skill_terms_match_by_concept(self):
        skill_ratio, matched_skills, missing_skills = calculate_percentage_match(
            ["Python"], ["Programming", "Database"]
        )
        subject_ratio, matched_subjects, missing_subjects = calculate_percentage_match(
            ["Arts & Design"], ["Arts"]
        )

        self.assertEqual(skill_ratio, 0.5)
        self.assertEqual(matched_skills, ["programming"])
        self.assertEqual(missing_skills, ["database"])
        self.assertEqual(subject_ratio, 1)
        self.assertEqual(matched_subjects, ["arts"])
        self.assertEqual(missing_subjects, [])

    def test_missing_profile_signals_have_no_overlap_points(self):
        analysis = generate_recommendation_analysis(self.profile(
            marks_cgpa=None, favorite_subjects=None, skills=None, interests=None, study_preference=None,
        ), self.career())
        self.assertEqual(analysis["score"], 0.0)
        self.assertEqual(analysis["eligibility_status"], "requires_verification")
        self.assertEqual(analysis["matched_skills"], [])
        self.assertEqual(analysis["missing_skills"], ["python", "sql"])

    def test_missing_career_requirements_preserve_existing_partial_score(self):
        analysis = generate_recommendation_analysis(
            self.profile(),
            self.career(minimum_marks=None, related_interests=None, required_skills=[], required_subjects=None),
        )
        self.assertEqual(analysis["score"], 30.0)
        self.assertEqual(analysis["eligibility_status"], "eligible")
        self.assertEqual(analysis["missing_skills"], [])
        self.assertEqual(analysis["missing_subjects"], [])

    def test_conflicting_interests_and_duplicate_skill_labels_use_distinct_overlap(self):
        profile = self.profile(interests=["Technology", "Law"], skills=["Python", "python ", "PYTHON"])
        tech = generate_recommendation_analysis(profile, self.career())
        law = generate_recommendation_analysis(profile, self.career(
            title="Legal researcher", field="Law", related_interests=["Law", "History"],
            required_skills=["Research", "Writing"], required_subjects=["History", "Civics"],
        ))
        self.assertEqual(tech["matched_interests"], ["technology"])
        self.assertEqual(tech["matched_skills"], ["python"])
        self.assertEqual(law["matched_interests"], ["law"])
        self.assertEqual(law["matched_skills"], [])
        self.assertGreater(tech["score"], law["score"])


class AdminAuthorizationTests(unittest.TestCase):
    def test_admin_role_is_accepted_case_insensitively(self):
        self.assertIsNone(require_admin(SimpleNamespace(role="ADMIN", status="active")))

    def test_student_role_is_rejected(self):
        with self.assertRaises(HTTPException) as error:
            require_admin(SimpleNamespace(role="student"))

        self.assertEqual(error.exception.status_code, 403)
        self.assertEqual(error.exception.detail, "Admin access required.")


if __name__ == "__main__":
    unittest.main()
