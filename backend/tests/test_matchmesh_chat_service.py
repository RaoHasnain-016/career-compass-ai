from types import SimpleNamespace
import unittest
from unittest.mock import patch

from app.services import marketplace_matching_service
from app.services.matchmesh_chat_service import render_matchmesh_focus, retrieve_matchmesh_chat


class MatchMeshChatTests(unittest.TestCase):
    def setUp(self):
        self.profile = SimpleNamespace(
            academic_level="Matric", country="Pakistan", class_degree="Class 10",
            favorite_subjects=["Computer Science", "Mathematics"], skills=["Programming"],
            interests=["Software & apps", "Digital products"], study_preference="Career direction: Technology",
        )

    def test_profile_recommendations_retrieve_current_options_with_catalog_sources(self):
        reply = retrieve_matchmesh_chat("What should I study after Matric?", self.profile)
        self.assertEqual(reply.context["career_task"], {"intent": "suggest", "status": "ready"})
        self.assertEqual(reply.context["profile"], {"education_stage": "school", "country": "PK"})
        self.assertEqual(reply.evidence["topic"], "career_recommendations")
        self.assertIsNone(reply.evidence["checked_at"])
        ids = [row["id"] for row in reply.evidence["items"]]
        self.assertIn("school-ics-pk", ids)
        self.assertTrue(all(row["url"].startswith("https://") and row["next_steps"] for row in reply.evidence["items"]))
        self.assertTrue(all(option_id.startswith("school-") for option_id in ids))
        for question in ("What should I study next?", "Whats my best career?"):
            with self.subTest(question=question):
                self.assertEqual(retrieve_matchmesh_chat(question, self.profile).context["career_task"], reply.context["career_task"])

    def test_named_comparison_can_answer_even_with_no_ranker(self):
        with patch.object(marketplace_matching_service, "load_matchmesh_ranker", return_value=None):
            reply = retrieve_matchmesh_chat("Compare ICS vs DAE", self.profile)
        self.assertEqual(reply.context["career_task"], {"intent": "compare", "status": "ready"})
        self.assertEqual([row["id"] for row in reply.evidence["items"]], ["school-ics-pk", "school-dae-exploration"])
        self.assertTrue(all(row["match_score"] is None for row in reply.evidence["items"]))
        self.assertIn("subject combinations", reply.fallback)

    def test_only_named_stage_and_country_appropriate_comparison_options_are_used(self):
        reply = retrieve_matchmesh_chat("Compare ICS and Biostatistics specialist", self.profile)
        self.assertEqual(reply.context["career_task"]["status"], "partial_compare")
        self.assertEqual([row["id"] for row in reply.evidence["items"]], ["school-ics-pk"])
        self.assertNotIn("Biostatistics specialist", reply.fallback)
        self.profile.country = "Australia"
        reply = retrieve_matchmesh_chat("Which subjects should I study for ICS?", self.profile)
        self.assertEqual(reply.context["career_task"]["status"], "unconfirmed")
        self.assertFalse(reply.evidence["items"])

    def test_long_term_goal_is_only_related_stage_scoped_exploration(self):
        reply = retrieve_matchmesh_chat("Can I become a software engineer after Matric?", self.profile)
        self.assertEqual(reply.context["career_task"]["status"], "related")
        self.assertTrue(reply.evidence["items"])
        self.assertTrue(all(row["id"].startswith("school-") for row in reply.evidence["items"]))
        self.assertIn("longer-term path", reply.fallback)

    def test_followup_resolves_names_from_the_latest_answer(self):
        history = [SimpleNamespace(
            question="What should I study after Matric?", response="Explore ICS. Then compare it with Matric to DAE study route.",
        )]
        reply = retrieve_matchmesh_chat("Why the second one?", self.profile, history=history)
        self.assertEqual([row["id"] for row in reply.evidence["items"]], ["school-dae-exploration"])
        first_step = retrieve_matchmesh_chat("What should I do first?", self.profile, history=history)
        self.assertEqual([row["id"] for row in first_step.evidence["items"]], ["school-ics-pk"])
        self.assertEqual(len(first_step.context["recent_chat"]), 1)
        comparison = retrieve_matchmesh_chat("Can you compare them?", self.profile, history=history)
        self.assertEqual([row["id"] for row in comparison.evidence["items"]], ["school-ics-pk", "school-dae-exploration"])

    def test_missing_or_mismatched_stage_asks_for_clarification(self):
        reply = retrieve_matchmesh_chat("Recommend the best pathway for me", None)
        self.assertEqual(reply.context["career_task"]["status"], "need_profile")
        self.assertIn("Profile Setup", reply.fallback)
        self.profile.academic_level = "Master"
        reply = retrieve_matchmesh_chat("What can I study after Matric?", self.profile)
        self.assertEqual(reply.context["career_task"]["status"], "stage_conflict")
        self.assertFalse(reply.evidence["items"])

    def test_roman_urdu_comparison_and_non_career_questions(self):
        reply = retrieve_matchmesh_chat("ICS aur DAE mein kya farq hai?", self.profile)
        self.assertIn("maujooda taleemi satah", reply.fallback)
        urdu = retrieve_matchmesh_chat("میٹرک کے بعد کیا کروں؟", self.profile)
        self.assertIn("آپ کی پروفائل", urdu.fallback)
        for question in ("Are ICS admission deadlines confirmed?", "What skills should I improve first?", "Hello", "How many hours are in a day?"):
            with self.subTest(question=question):
                self.assertIsNone(retrieve_matchmesh_chat(question, self.profile))

    def test_learned_wording_keeps_stage_evidence_and_language(self):
        question = "Agla mor mere liye konsa theek rahega?"
        self.assertIsNone(retrieve_matchmesh_chat(question, self.profile))
        reply = retrieve_matchmesh_chat(question, self.profile, intent_hint="career_suggest", learned_language="ur-Latn")
        self.assertEqual(reply.language, "ur-Latn")
        self.assertEqual(reply.context["career_task"]["intent"], "suggest")
        self.assertTrue(all(row["id"].startswith("school-") for row in reply.evidence["items"]))
        self.assertTrue(reply.evidence["items"])
        self.assertIsNone(retrieve_matchmesh_chat("Admissions deadline?", self.profile, intent_hint="career_suggest"))

    def test_learned_hint_keeps_assignment_writing_in_general_chat(self):
        reply = retrieve_matchmesh_chat(
            "Can you suggest one short name for my plant science project?", self.profile,
            intent_hint="career_suggest",
        )
        self.assertIsNone(reply)

    def test_learned_comparison_resolves_against_previous_grounded_options(self):
        history = [SimpleNamespace(question="What should I study after Matric?", response="Explore ICS and Matric to DAE study route.")]
        reply = retrieve_matchmesh_chat("How do they stack up?", self.profile, history=history, intent_hint="career_compare")
        self.assertEqual(reply.context["career_task"], {"intent": "compare", "status": "ready"})
        self.assertEqual([row["id"] for row in reply.evidence["items"]], ["school-ics-pk", "school-dae-exploration"])

    def test_model_focus_changes_emphasis_without_changing_the_retrieved_options(self):
        reply = retrieve_matchmesh_chat("Compare ICS and DAE.", self.profile)
        requirements = render_matchmesh_focus(reply, "requirements")
        steps = render_matchmesh_focus(reply, "steps")
        self.assertNotEqual(requirements, steps)
        self.assertTrue(all(row["title"] in requirements and row["title"] in steps for row in reply.evidence["items"]))
        self.assertTrue(all(row["education_requirement"] in requirements for row in reply.evidence["items"]))
