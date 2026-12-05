"""Synthetic profiles exercised against the shipped model and curated resources."""

import unittest
from types import SimpleNamespace
from unittest.mock import Mock

from app.services.career_assessment_service import assessed_focus, assessment_state, record_assessment_answer
from app.services.learning_service import learning_signals, recommend_courses
from app.services.learning_sources import curated_courses
from app.services.marketplace_matching_service import analyze_marketplace
from app.services.pathway_plan_service import build_pathway_recommendations
from app.services.recommendation_profile import career_domain_allowed, normalize_student
from app.services.recommendation_service import academic_stage_status


def student(level, stream="", direction="", subjects=(), interests=(), skills=(), **details):
    return SimpleNamespace(**{
        "academic_level": level, "class_degree": stream, "country": "Pakistan", "marks_cgpa": 78,
        "favorite_subjects": list(subjects), "weak_subjects": [], "interests": list(interests),
        "skills": list(skills), "selected_career_id": None,
        "study_preference": f"Video-based learning | Education stream: {stream} | Career direction: {direction}",
        **details,
    })


HEALTH = dict(
    subjects=("Biology", "Chemistry", "English", "General Science"),
    skills=("Scientific Observation", "Communication"),
    weak_subjects=["Mathematics", "Computer Science", "Arts & Design", "Social Studies"],
)


def recommendations(profile, catalog=None):
    db = Mock()
    db.scalar.return_value = profile
    db.execute.return_value = []
    return recommend_courses(curated_courses() if catalog is None else catalog, learning_signals(db, "student"), profile_only=True)


class ContextualRecommendationsTests(unittest.TestCase):
    def test_a_matric_health_uses_health_pathways_and_foundations(self):
        profile = student("Matric", "Science", "Health & Science", **HEALTH)
        plan = build_pathway_recommendations(profile)
        self.assertEqual(plan["country"], "PK")
        self.assertEqual([item["id"] for item in plan["primary_paths"]], [
            "school-allied-health-hssc-pk", "school-fsc-pre-medical-pk",
        ])
        for pathway in plan["primary_paths"]:
            self.assertEqual(pathway["stages"][0]["stage_code"], "school")
            self.assertEqual(pathway["stages"][1]["stage_code"], "senior_secondary")
            self.assertTrue(pathway["stages"][1]["requirements"])
            self.assertTrue(pathway["why"])
        courses = recommendations(profile)
        self.assertEqual([course["id"] for course in courses], ["openstax-biology", "openstax-anatomy-introduction"])
        self.assertTrue(all(course["difficulty"] == "beginner" and course["reason"] for course in courses))
        self.assertIn("chemistry", courses[0]["skills"])
        self.assertTrue(all("Computer Science" not in course["reason"] for course in courses))
        assessment = assessment_state(profile)
        self.assertEqual(assessment["stage"], "school")
        self.assertIn("at school", assessment["question"]["prompt"])
        self.assertEqual(assessment["question"]["choices"][0]["id"], "health")
        self.assertFalse(career_domain_allowed(normalize_student(profile), {"title": "Software Engineer", "field": "Technology"}))

    def test_b_to_g_rank_real_pathways_with_stage_specific_courses_and_questions(self):
        cases = [
            ("B", student("Intermediate", "FSc Pre-Medical", "Health & Science", ("Biology", "Chemistry"), ("Medical Sciences",)),
             "senior_secondary", "senior-health-allied-entry", "openstax-biology", "health", "current subjects"),
            ("C", student("Intermediate", "FSc Pre-Engineering", "Engineering", ("Physics", "Mathematics"), ("Engineering Design",)),
             "senior_secondary", "senior-engineering-entry", "openstax-dc-circuits", "engineering", "current subjects"),
            ("D", student("Intermediate", "ICS", "Technology", ("Computer Science", "Mathematics"), ("Programming",)),
             "senior_secondary", "senior-computing-entry", "harvard-cs50p-functions-lecture", "computing", "current subjects"),
            ("E", student("Intermediate", "ICom", "Commerce", ("Accounting", "Economics"), ("Finance",)),
             "senior_secondary", "senior-finance-logistics-entry", "openstax-accounting", "business", "current subjects"),
            ("F", student("Undergraduate", "BS Computer Science", "Technology", ("Programming", "Databases"), ("Software Engineering",), ("Python", "SQL")),
             "undergraduate", "undergrad-software-development", "harvard-cs50-sql", "computing", "degree or specialization"),
            ("G", student("Undergraduate", "BBA", "Business & Finance", ("Economics", "Marketing"), ("Business Analytics",)),
             "undergraduate", "undergrad-fraud-operations", "career-compass-budget-project", "business", "degree or specialization"),
        ]
        for label, profile, stage, path, resource, domain, prompt in cases:
            with self.subTest(profile=label):
                plan = build_pathway_recommendations(profile)
                self.assertEqual(plan["education_stage"], stage)
                self.assertEqual(plan["country"], "PK")
                self.assertEqual(plan["primary_paths"][0]["id"], path)
                self.assertTrue(plan["primary_paths"][0]["evidence"])
                assessment = assessment_state(profile)
                self.assertIn(prompt, assessment["question"]["prompt"])
                self.assertEqual(assessment["question"]["choices"][0]["id"], domain)
                courses = recommendations(profile)
                self.assertIn(resource, [course["id"] for course in courses])
                self.assertTrue(all(stage in course["academic_levels"] and course["reason"] for course in courses))
                if label in {"B", "E"}:
                    self.assertNotIn("postgresql-sql-tutorial", {course["id"] for course in courses})
        self.assertEqual(academic_stage_status(cases[0][1], SimpleNamespace(required_education="MBBS degree")), "foundation_stage")

    def test_h_mixed_interests_prompt_clarification_and_preserve_both_fields(self):
        profile = student("Matric", "Science", "Health & Science", ("Biology", "Computer Science"), ("Programming",))
        payload = build_pathway_recommendations(profile)
        self.assertTrue(payload["analysis"]["clarification_suggested"])
        self.assertEqual({item["field"] for item in payload["primary_paths"]}, {"Health & Science", "Technology"})
        observed = []
        for question, choice in (("focus", "health"), ("approach", "evidence"), ("experience", "new")):
            profile.study_preference, state = record_assessment_answer(profile, question, choice)
            observed.append(state)
        self.assertIn("human biology", observed[0]["question"]["prompt"])
        self.assertIn("school assignment", observed[1]["question"]["prompt"])
        self.assertEqual(observed[2]["report"]["domain"], "Health and life sciences")
        self.assertEqual(assessed_focus(normalize_student(profile)), "health")
        self.assertFalse(analyze_marketplace(profile)["analysis"]["clarification_suggested"])
        profile.class_degree = "Class 9"
        self.assertEqual(assessment_state(profile)["answered"], 0)

    def test_i_incomplete_profile_avoids_scores_and_unrelated_learning(self):
        profile = student("", country=None)
        result = analyze_marketplace(profile)
        self.assertTrue(result["needs_profile"])
        self.assertEqual(result["scored_count"], 0)
        self.assertEqual(assessment_state(profile)["status"], "profile_needed")
        self.assertEqual(recommendations(profile), [])

    def test_prerequisites_metadata_country_and_academic_aliases(self):
        profile = student("Matric", "Science", "Health & Science", country="India", **HEALTH)
        result = analyze_marketplace(profile)
        self.assertEqual(result["country"], "IN")
        self.assertTrue(result["results"])
        self.assertTrue(all(not item["id"].endswith("-pk") for item in result["results"]))
        base = recommendations(profile)[0]
        self.assertEqual(recommendations(profile, [
            {**base, "id": "metadata-missing", "academic_levels": []},
            {**base, "id": "not-reviewed", "verification_status": "unverified"},
            {**base, "id": "missing-skill", "prerequisite_skills": ["Microscopy"]},
            {**base, "id": "advanced", "difficulty": "advanced"},
        ]), [])
        self.assertEqual(normalize_student(student("Other", "MPhil")).stage, "postgraduate")
        self.assertEqual(normalize_student(student("Intermediate", "pre medical")).stream, "Pre-Medical")
        self.assertEqual(normalize_student(student("Other", "DAE")).stage, "diploma")
        self.assertEqual(normalize_student(student("Grade 8")).stage, "school")

    def test_cross_domain_career_requires_actual_support_for_both_domains(self):
        career = {"title": "Health Informatics", "field": "Health & Science"}
        self.assertFalse(career_domain_allowed(normalize_student(student("Undergraduate", "Biology")), career))
        profile = student("Undergraduate", "Biology", "Health & Science", ("Biology",), ("Programming",))
        self.assertTrue(career_domain_allowed(normalize_student(profile), career))
