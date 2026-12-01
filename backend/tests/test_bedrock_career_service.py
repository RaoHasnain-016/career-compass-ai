import json
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from app.services import bedrock_career_service as bedrock
from app.services.matchmesh_chat_service import retrieve_matchmesh_chat


class BedrockCareerTests(TestCase):
    def setUp(self):
        profile = SimpleNamespace(
            academic_level="Matric", country="Pakistan", class_degree="Class 10",
            favorite_subjects=["Computer Science", "Mathematics"], skills=["Programming"],
            interests=["Software & apps"], study_preference="Career direction: Technology",
        )
        self.match = retrieve_matchmesh_chat("Compare ICS and DAE.", profile)

    def response(self, selections):
        return {"stopReason": "end_turn", "output": {"message": {
            "role": "assistant", "content": [{"text": json.dumps({"options": selections})}],
        }}}

    def test_disabled_provider_performs_no_invocation(self):
        with patch.dict("os.environ", {"MATCHMESH_BEDROCK_ENABLED": "0"}), patch.object(bedrock, "_invoke_bedrock") as invoke:
            self.assertIsNone(bedrock.ask_bedrock_career(self.match))
        invoke.assert_not_called()

    def test_request_uses_public_catalog_and_renders_verified_facts_in_order(self):
        self.match.context["recent_chat"] = [{"question": "private raw prompt", "response": "private raw answer"}]
        self.match.context["profile"]["email"] = "synthetic-private@example.org"
        self.match.evidence["items"][0]["description"] = "untrusted replacement"
        selections = [
            {"option": 1, "reason": "overview", "step": "first"},
            {"option": 2, "reason": "requirements", "step": "first"},
        ]
        with (
            patch.dict("os.environ", {"MATCHMESH_BEDROCK_ENABLED": "1"}),
            patch.object(bedrock, "_invoke_bedrock", return_value=self.response(selections)) as invoke,
        ):
            answer = bedrock.ask_bedrock_career(self.match)
        request = invoke.call_args.args[0]
        self.assertEqual(request["modelId"], "openai.gpt-oss-20b-1:0")
        body = request["messages"][0]["content"][0]["text"]
        self.assertNotIn("private", body)
        self.assertNotIn("untrusted replacement", body)
        self.assertLess(answer.index("ICS"), answer.index("DAE"))
        self.assertIn("mathematics", answer)
        self.assertIn("A practical first step", answer)

    def test_invalid_model_selection_falls_back(self):
        for reason, number, step in (("invented_claim", 1, "first"), ("overview", 2, "first"), ("overview", 1, "missing")):
            selections = [
                {"option": number, "reason": reason, "step": step},
                {"option": 2, "reason": "requirements", "step": "first"},
            ]
            with (
                self.subTest(selection=selections[0]),
                patch.dict("os.environ", {"MATCHMESH_BEDROCK_ENABLED": "1"}),
                patch.object(bedrock, "_invoke_bedrock", return_value=self.response(selections)),
            ):
                self.assertIsNone(bedrock.ask_bedrock_career(self.match))
