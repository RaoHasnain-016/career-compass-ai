"""Run from backend with: python -m unittest discover -s tests -v."""

import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

import firebase_admin
import httpx
from openai import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    RateLimitError,
)

# Import the route without reading credentials, loading .env, or connecting to a
# database. Firebase authentication is exercised in test_firebase_auth.py.
with patch.dict(
    os.environ,
    {
        "OPENROUTER_API_KEY": "test-provider-key",
        "FIREBASE_CREDENTIALS_PATH": "unused-in-tests.json",
        "DATABASE_URL": "sqlite+pysqlite:///:memory:",
    },
):
    with patch("dotenv.load_dotenv"), patch.dict(
        firebase_admin._apps, {"[DEFAULT]": object()}
    ):
        from app.routes import chatbot_routes
        from app.schemas.chatbot_schema import ChatbotRequest
        from app.services import chatbot_service
        from app.services.chat_intent_service import ChatSignal


class ChatbotServiceTests(unittest.TestCase):
    def setUp(self):
        self.provider = self.enterContext(patch.object(chatbot_service, "client"))
        self.enterContext(
            patch.object(chatbot_service, "OPENROUTER_API_KEY", "test-provider-key")
        )
        self.create = self.provider.chat.completions.create
        self.request = httpx.Request("POST", "https://provider.invalid/chat")

    def ask(self):
        return chatbot_service.ask_career_chatbot(
            user_message="What should I learn first?",
            context="Student is interested in software development.",
        )

    def assert_service_error(self, expected_status):
        with self.assertRaises(chatbot_service.ChatbotServiceError) as raised:
            self.ask()
        self.assertEqual(raised.exception.status_code, expected_status)
        self.assertTrue(raised.exception.detail.strip())
        self.assertNotIn("private-provider-diagnostic", raised.exception.detail)
        return raised.exception

    def test_success_returns_trimmed_provider_answer_with_student_context(self):
        self.create.return_value = SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(content="  Start with Python basics.\n")
                )
            ]
        )

        self.assertEqual(self.ask(), "Start with Python basics.")
        self.create.assert_called_once()
        messages = self.create.call_args.kwargs["messages"]
        self.assertTrue(any(message["role"] == "system" for message in messages))
        user_messages = "\n".join(
            message["content"] for message in messages if message["role"] == "user"
        )
        self.assertIn("What should I learn first?", user_messages)
        self.assertIn("Student is interested in software development.", user_messages)
        self.assertIn(
            "openrouter/free",
            self.create.call_args.kwargs["extra_body"]["models"],
        )

    def test_unconfigured_provider_is_unavailable_without_making_a_request(self):
        for key in (None, "", "YOUR_OPENROUTER_API_KEY"):
            with self.subTest(key=key), patch.object(
                chatbot_service, "OPENROUTER_API_KEY", key
            ):
                self.assert_service_error(503)
        self.create.assert_not_called()

    def test_multilingual_questions_and_replies_preserve_their_scripts(self):
        exchanges = (
            ("مجھے کون سی مہارت سیکھنی چاہیے؟", "پہلے اپنی بنیادی مہارتوں پر کام کریں۔"),
            ("Mujhe konsi skill seekhni chahiye?", "Pehle apni bunyadi skills behtar karein."),
            ("ما المهارة التي أتعلمها أولاً؟", "ابدأ بالمهارات الأساسية."),
            ("我应该先学习什么技能？", "先学习基础技能。"),
        )
        for question, answer in exchanges:
            with self.subTest(question=question):
                self.create.return_value = SimpleNamespace(
                    choices=[SimpleNamespace(message=SimpleNamespace(content=answer))]
                )
                result = chatbot_service.ask_career_chatbot(question, "Student profile context.")

                self.assertEqual(result, answer)
                messages = self.create.call_args.kwargs["messages"]
                self.assertTrue(
                    any(question in item["content"] for item in messages if item["role"] == "user")
                )

    def test_timeout_and_connection_errors_have_retryable_statuses(self):
        failures = (
            (APITimeoutError(request=self.request), 504),
            (
                APIConnectionError(
                    message="private-provider-diagnostic", request=self.request
                ),
                503,
            ),
        )
        for error, expected_status in failures:
            with self.subTest(error=type(error).__name__):
                self.create.side_effect = error
                self.assert_service_error(expected_status)

    def test_provider_status_errors_are_mapped_without_exposing_diagnostics(self):
        for provider_status in (401, 402, 403, 404, 400, 500):
            with self.subTest(provider_status=provider_status):
                error_type = RateLimitError if provider_status == 429 else APIStatusError
                self.create.side_effect = error_type(
                    "private-provider-diagnostic",
                    response=httpx.Response(provider_status, request=self.request),
                    body={"error": "private-provider-diagnostic"},
                )
                expected = 503 if provider_status in (401, 402, 403, 404, 429) else 502
                self.assert_service_error(expected)

    def test_rate_limit_returns_profile_based_guidance(self):
        self.create.side_effect = RateLimitError(
            "private-provider-diagnostic",
            response=httpx.Response(429, request=self.request),
            body={"error": "private-provider-diagnostic"},
        )

        answer = chatbot_service.ask_career_chatbot(
            "Which skill should I learn?",
            '{"selected_career":{"title":"Software Engineer"},"recommendations":[{"missing_skills":["Python"]}]}',
        )

        self.assertIn("Software Engineer", answer)
        self.assertIn("Python", answer)

    def test_missing_choices_and_empty_answers_are_failures(self):
        malformed_completions = [
            None,
            SimpleNamespace(),
            SimpleNamespace(choices=None),
            SimpleNamespace(choices=[]),
            SimpleNamespace(choices=[SimpleNamespace()]),
            SimpleNamespace(choices=[SimpleNamespace(message=None)]),
        ]
        malformed_completions.extend(
            SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=content))]
            )
            for content in (None, "", " \n\t ")
        )
        for completion in malformed_completions:
            with self.subTest(completion=completion):
                self.create.return_value = completion
                self.assert_service_error(502)

    def test_unexpected_provider_error_is_a_bad_gateway_response(self):
        self.create.side_effect = RuntimeError("private-provider-diagnostic")
        self.assert_service_error(502)


class ChatbotRouteTests(unittest.TestCase):
    def setUp(self):
        self.user = SimpleNamespace(user_id=uuid4())
        self.db = MagicMock()
        query = self.db.query.return_value
        query.filter.return_value = query
        query.order_by.return_value = query
        query.limit.return_value = query
        query.first.return_value = None
        query.all.return_value = []
        self.enterContext(
            patch.object(chatbot_routes, "get_current_db_user", return_value=self.user)
        )
        self.enterContext(
            patch.object(chatbot_routes, "build_chatbot_context", return_value="context")
        )
        self.ask_provider = self.enterContext(
            patch.object(chatbot_routes, "ask_career_chatbot")
        )
        self.enterContext(patch.dict(os.environ, {"LOCAL_CHAT_MODEL_PATH": ""}))
        self.signal = self.enterContext(patch.object(chatbot_routes, "predict_chat_signal", return_value=ChatSignal()))

    def ask(self, mode="guidance", message="  Help me plan my next step.  "):
        return chatbot_routes.ask_chatbot(
            ChatbotRequest(message=message, mode=mode),
            firebase_user={"uid": "test-user"},
            db=self.db,
        )

    def test_provider_failures_return_saved_guidance_without_provider_diagnostics(self):
        self.db.refresh.side_effect = lambda message: setattr(message, "message_id", uuid4())
        for status_code in (502, 503, 504):
            with self.subTest(status_code=status_code):
                self.ask_provider.side_effect = chatbot_service.ChatbotServiceError(
                    status_code=status_code,
                    detail="Private provider diagnostic.",
                )
                with patch.object(chatbot_routes, "build_chatbot_context", return_value='{"profile":null}'):
                    response = self.ask()
                self.assertEqual(response["reply_mode"], "knowledge_fallback")
                self.assertIn("Profile Setup", response["response"])
                self.assertNotIn("Private provider diagnostic", response["response"])

    def test_successful_answer_is_saved_and_returned(self):
        self.ask_provider.return_value = "Start by reviewing your missing skills."
        message_id = uuid4()
        self.db.refresh.side_effect = lambda message: setattr(
            message, "message_id", message_id
        )

        response = self.ask()

        self.ask_provider.assert_called_once_with(
            user_message="Help me plan my next step.", context="context"
        )
        self.db.add.assert_called_once()
        saved_message = self.db.add.call_args.args[0]
        self.assertEqual(saved_message.user_id, self.user.user_id)
        self.assertEqual(saved_message.question, "Help me plan my next step.")
        self.assertEqual(saved_message.response, "Start by reviewing your missing skills.")
        self.db.commit.assert_called_once_with()
        self.db.refresh.assert_called_once_with(saved_message)
        self.assertEqual(
            response,
            {
                "message_id": str(message_id),
                "question": "Help me plan my next step.",
                "response": "Start by reviewing your missing skills.",
            },
        )

    def test_saved_guidance_does_not_call_the_model(self):
        self.db.refresh.side_effect = lambda message: setattr(message, "message_id", uuid4())
        with patch.object(
            chatbot_routes, "answer_from_saved_guidance",
            return_value=chatbot_service.ChatbotReply("Start with SQL.", "profile_guidance"),
        ):
            response = self.ask()
        self.ask_provider.assert_not_called()
        self.assertEqual(response["reply_mode"], "profile_guidance")
        self.assertEqual(response["response"], "Start with SQL.")

    def test_general_question_uses_configured_local_model_without_profile_context(self):
        query = self.db.query.return_value
        query.all.return_value = [
            SimpleNamespace(question="I am practising speeches.", response="Try reading a paragraph aloud."),
            SimpleNamespace(question="Earlier topic", response="Older context."),
        ]
        self.signal.return_value = ChatSignal(intent="general", language="en", confidence=0.85)

        def local_answer(question, *, previous_turn, language):
            self.db.rollback.assert_called_once()
            self.assertEqual(question, "Can you help me draft a toast?")
            self.assertEqual(previous_turn, {"question": "I am practising speeches.", "response": "Try reading a paragraph aloud."})
            self.assertEqual(language, "en")
            return "Thank everyone for coming and share one story about the person you are celebrating."

        with (
            patch.dict(os.environ, {"LOCAL_CHAT_MODEL_PATH": "/srv/models/smol.gguf"}),
            patch.object(chatbot_routes, "ask_local_general_chatbot", side_effect=local_answer) as local,
        ):
            response = self.ask(message="Can you help me draft a toast?")
        self.assertEqual(response["reply_mode"], "local_llm")
        self.assertIn("share one story", response["response"])
        local.assert_called_once()
        self.ask_provider.assert_not_called()

    def test_unavailable_local_generation_does_not_send_general_prompt_to_remote_provider(self):
        with (
            patch.dict(os.environ, {"LOCAL_CHAT_MODEL_PATH": "/srv/models/smol.gguf"}),
            patch.object(chatbot_routes, "ask_local_general_chatbot", side_effect=chatbot_routes.LocalChatError("private details")),
        ):
            response = self.ask(message="Could you draft a thank-you note for my teacher?")
        self.assertEqual(response["reply_mode"], "knowledge_fallback")
        self.assertNotIn("private details", response["response"])
        self.ask_provider.assert_not_called()

    def test_learned_resource_request_links_to_the_correct_learning_tab(self):
        self.signal.return_value = ChatSignal(intent="career_resources", language="ur-Latn", confidence=0.88)
        with patch.object(chatbot_routes, "ask_local_general_chatbot") as local:
            response = self.ask(message="Koi likhi hui articles dikhayein")
        self.assertEqual(response["source_topic"], "learning_resources")
        self.assertIn("Articles", response["response"])
        self.assertIn("maujooda", response["response"])
        self.assertEqual(response["sources"][0]["url"], "/resources?format=article")
        local.assert_not_called()
        self.ask_provider.assert_not_called()
        self.assertIsNone(chatbot_service.learning_resource_format("What is one simple way to practice public speaking?", "career_resources"))

    def test_article_shortcut_has_a_filtered_link_without_model_assistance(self):
        with patch.object(chatbot_routes, "build_chatbot_context", return_value='{"profile":null}'):
            response = self.ask(message="Suggest free articles for my missing skills.")
        self.assertEqual(response["sources"][0]["url"], "/resources?format=article")
        self.ask_provider.assert_not_called()

    def test_admissions_source_route_takes_precedence_when_local_runtime_is_configured(self):
        with (
            patch.dict(os.environ, {"LOCAL_CHAT_MODEL_PATH": "/srv/models/smol.gguf", "CHATBOT_LIVE_KNOWLEDGE": "0"}),
            patch.object(chatbot_routes, "ask_local_general_chatbot") as local,
        ):
            response = self.ask(message="When is the admissions deadline this year?")
        self.assertEqual(response["reply_mode"], "official_sources")
        self.assertEqual(response["source_topic"], "admissions")
        self.assertEqual(response["source_status"], "profile_needed")
        self.signal.assert_not_called()
        local.assert_not_called()

    def test_standalone_greetings_and_calculations_skip_profile_and_model(self):
        self.db.refresh.side_effect = lambda message: setattr(message, "message_id", uuid4())
        for message, mode, expected in (
            ("Hi!", "casual_chat", "Hi"),
            ("AOA", "casual_chat", "Wa alaikum"),
            ("72 out of 90 as a percentage", "general_guidance", "80%"),
        ):
            with self.subTest(message=message):
                response = self.ask(message=message)
                self.assertEqual(response["reply_mode"], mode)
                self.assertIn(expected.casefold(), response["response"].casefold())
        self.db.query.assert_not_called()
        self.assertEqual(self.db.commit.call_count, 3)
        self.ask_provider.assert_not_called()

    def test_curated_knowledge_replies_cite_the_original_reference(self):
        self.db.refresh.side_effect = lambda message: setattr(message, "message_id", uuid4())
        for question, snippet, host in (
            ("AOA, how do I write a CV?", "projects", "nationalcareers.service.gov.uk"),
            ("Interview ki tayari kaise karun?", "Aisa project", "nationalcareers.service.gov.uk"),
            ("پاکستان کا ووکیشنل فریم ورک کیا ہے؟", "فنی تعلیم", "navttc.gov.pk"),
        ):
            with self.subTest(question=question):
                response = self.ask(message=question)
                self.assertEqual(response["reply_mode"], "knowledge_base")
                self.assertEqual(response["source_status"], "reference")
                self.assertIsNone(response["sources_checked_at"])
                self.assertIn(snippet, response["response"])
                self.assertTrue(response["sources"][0]["url"].startswith(f"https://{host}/"))
        self.ask_provider.assert_not_called()
        self.db.query.assert_not_called()

    def matric_computing_profile(self):
        return SimpleNamespace(
            academic_level="Matric", country="Pakistan", class_degree="Class 10",
            skills=["Programming", "Problem Solving"], favorite_subjects=["Computer Science", "Mathematics"],
            interests=["Software & apps", "Digital products"], study_preference="Career direction: Technology",
        )

    def test_comparison_uses_current_stage_matched_options_without_a_model(self):
        self.db.refresh.side_effect = lambda message: setattr(message, "message_id", uuid4())
        self.db.query.return_value.first.return_value = self.matric_computing_profile()
        with patch.object(chatbot_routes, "ask_local_chatbot", side_effect=chatbot_routes.LocalChatError("busy")):
            response = self.ask(message="Compare my top two pathways.")
        self.assertEqual(response["reply_mode"], "career_guidance")
        self.assertEqual(response["source_topic"], "career_recommendations")
        self.assertEqual(len(response["sources"]), 2)
        self.assertTrue(all(row["title"] in response["response"] and row["url"] for row in response["sources"]))
        self.assertNotIn("Data Analyst", response["response"])
        self.assertIn("ICS", response["response"])
        self.ask_provider.assert_not_called()
        self.db.rollback.assert_called_once()

    def test_school_skill_plan_uses_pathway_and_not_an_old_saved_career(self):
        self.db.refresh.side_effect = lambda message: setattr(message, "message_id", uuid4())
        self.db.query.return_value.first.return_value = self.matric_computing_profile()
        with (
            patch.object(chatbot_routes, "list_active_recommendations") as saved,
            patch.object(chatbot_routes, "ask_local_chatbot") as model,
        ):
            reply = self.ask(message="What should I improve first?")
        self.assertEqual(reply["reply_mode"], "profile_analysis")
        self.assertIn("current education stage", reply["response"])
        self.assertIn("ICS", reply["response"])
        self.assertEqual(reply["source_topic"], "school_pathway_plan")
        self.assertTrue(reply["sources"][0]["url"].startswith("https://"))
        saved.assert_not_called()
        model.assert_not_called()

    def test_saved_named_match_takes_precedence_over_a_different_discovery_result(self):
        self.db.refresh.side_effect = lambda message: setattr(message, "message_id", uuid4())
        self.db.query.return_value.first.return_value = SimpleNamespace(academic_level="Bachelor's")
        fallback = SimpleNamespace(context={"career_task": {"intent": "suggest"}}, evidence={"items": []})
        with (
            patch.object(chatbot_routes, "retrieve_matchmesh_chat", return_value=fallback),
            patch.object(chatbot_routes, "answer_matchmesh_chat") as matchmesh,
            patch.object(chatbot_routes, "build_chatbot_context", return_value=json.dumps({
                "profile": {"academic_level": "Bachelor's"},
                "focused_matches": [{"title": "Medical Laboratory Technician", "match_score": 71.45}],
                "recommendations": [{"title": "Data Analyst", "match_score": 90.18}],
            })),
        ):
            reply = self.ask(message="Why is Medical Laboratory Technician recommended for me?")
        self.assertEqual(reply["reply_mode"], "profile_analysis")
        self.assertIn("71.45%", reply["response"])
        self.assertNotIn("Data Analyst", reply["response"])
        matchmesh.assert_not_called()

    def test_matchmesh_local_model_receives_grounded_context_after_read_transaction(self):
        self.db.refresh.side_effect = lambda message: setattr(message, "message_id", uuid4())
        self.db.query.return_value.first.return_value = self.matric_computing_profile()

        def local_reply(question, context):
            self.db.rollback.assert_called_once()
            data = json.loads(context)
            self.assertIn("ICS", question)
            self.assertEqual(data["profile"]["education_stage"], "school")
            self.assertEqual([item["id"] for item in data["career_options"]], ["school-ics-pk"])
            self.assertEqual(set(data["career_options"][0]), {"id", "title", "route_type"})
            self.assertNotIn("profile_id", context)
            return "steps"

        with patch.object(chatbot_routes, "ask_local_chatbot", side_effect=local_reply) as local:
            response = self.ask(message="Tell me about ICS.")
        self.assertEqual(response["reply_mode"], "career_llm")
        self.assertEqual(response["sources"][0]["id"], "school-ics-pk")
        self.assertIn("ICS", response["response"])
        self.assertIn("A practical first step", response["response"])
        local.assert_called_once()
        self.ask_provider.assert_not_called()

    def test_career_recommendation_without_profile_requests_details_locally(self):
        with patch.object(chatbot_routes, "ask_local_chatbot") as local:
            response = self.ask(message="Which pathways fit my profile?")
        self.assertEqual(response["reply_mode"], "career_guidance")
        self.assertIn("Profile Setup", response["response"])
        self.assertEqual(response["sources"], [])
        local.assert_not_called()
        self.ask_provider.assert_not_called()

    def test_bedrock_career_answer_uses_retrieved_options_and_reports_its_mode(self):
        self.db.query.return_value.first.return_value = self.matric_computing_profile()
        with (
            patch.object(chatbot_routes, "ask_bedrock_career", return_value="Compare ICS and DAE with your college.") as bedrock,
            patch.object(chatbot_routes, "ask_local_chatbot") as local,
        ):
            response = self.ask(message="Compare ICS and DAE.")
        self.assertEqual(response["reply_mode"], "bedrock_career_llm")
        self.assertEqual([item["id"] for item in response["sources"]], ["school-ics-pk", "school-dae-exploration"])
        self.assertEqual(bedrock.call_args.args[0].context["profile"]["education_stage"], "school")
        local.assert_not_called()

    def test_local_career_answer_cannot_add_an_unretrieved_catalog_option(self):
        self.db.query.return_value.first.return_value = self.matric_computing_profile()
        with patch.object(chatbot_routes, "ask_local_chatbot", return_value="Try ICS or become a Biostatistics specialist."):
            response = self.ask(message="Tell me about ICS.")
        self.assertEqual(response["reply_mode"], "career_guidance")
        self.assertNotIn("Biostatistics specialist", response["response"])
        self.assertEqual([row["id"] for row in response["sources"]], ["school-ics-pk"])
        self.ask_provider.assert_not_called()

    def test_pilot_is_opt_in_and_keeps_database_connection_out_of_generation(self):
        self.db.refresh.side_effect = lambda message: setattr(message, "message_id", uuid4())
        self.ask_provider.return_value = "Saved advice"

        def answer(question, context):
            self.db.rollback.assert_called()
            self.assertEqual(question, "  Help me plan my next step.  ")
            self.assertEqual(context, "context")
            return "Explore the introductory course."

        with (
            patch.object(chatbot_routes, "local_chat_pilot_available", return_value=True) as available,
            patch.object(chatbot_routes, "ask_local_chatbot", side_effect=answer) as local,
        ):
            self.assertEqual(self.ask()["response"], "Saved advice")
            available.assert_not_called()
            local.assert_not_called()
            response = self.ask(mode="pilot")
        self.assertEqual(response["response"], "Explore the introductory course.")
        self.assertEqual(response["reply_mode"], "conversation_pilot")
        self.ask_provider.assert_called_once()

    def test_pilot_unavailable_busy_or_too_long_uses_local_guidance(self):
        self.db.refresh.side_effect = lambda message: setattr(message, "message_id", uuid4())
        for available, message, invoked in (
            (False, "Help me plan my next step.", False),
            (True, "Help me plan my next step.", True),
            (True, "x" * 1601, False),
        ):
            with (
                self.subTest(available=available, invoked=invoked),
                patch.object(chatbot_routes, "build_chatbot_context", return_value='{"profile":null}'),
                patch.object(chatbot_routes, "local_chat_pilot_available", return_value=available),
                patch.object(chatbot_routes, "ask_local_chatbot", side_effect=chatbot_routes.LocalChatError(
                    "Private local error",
                )) as local,
            ):
                response = self.ask(mode="pilot", message=message)
                self.assertEqual(local.called, invoked)
                self.assertEqual(response["reply_mode"], "knowledge_fallback")
                self.assertNotIn("Private local error", response["response"])
        self.ask_provider.assert_not_called()

    def test_pilot_leaves_admissions_questions_with_official_sources(self):
        self.db.refresh.side_effect = lambda message: setattr(message, "message_id", uuid4())
        with (
            patch.dict(os.environ, {"CHATBOT_LIVE_KNOWLEDGE": "0"}),
            patch.object(chatbot_routes, "local_chat_pilot_available", return_value=True),
            patch.object(chatbot_routes, "ask_local_chatbot") as local,
        ):
            response = self.ask(mode="pilot", message="Are university admissions open?")
        self.assertEqual(response["reply_mode"], "official_sources")
        self.assertEqual(response["source_status"], "profile_needed")
        local.assert_not_called()
        self.ask_provider.assert_not_called()


if __name__ == "__main__":
    unittest.main()
