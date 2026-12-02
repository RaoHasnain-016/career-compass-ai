import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from app.services.chat_intent_service import ChatSignal, MODEL_PATH, load_chat_intent_model, predict_chat_signal
from ml.train_chat_intent import DATASET_PATH, expected, load_examples, measure


class ChatIntentTests(TestCase):
    def test_bundled_model_reproduces_held_out_metrics(self):
        data = json.loads(DATASET_PATH.read_text(encoding="utf-8"))
        report = json.loads(MODEL_PATH.read_text(encoding="utf-8"))["evaluation"]
        rows = load_examples(data)["test"]
        signals = [predict_chat_signal(row.text) for row in rows]
        for axis in ("intent", "language"):
            self.assertEqual(
                report["test"][axis],
                measure([expected(row, axis) for row in rows], [getattr(signal, axis) for signal in signals]),
            )

    def test_everyday_variants_and_resources_across_languages(self):
        samples = (
            ("Hellooo there!", "greeting", "en"),
            ("Aap aaj dopahar kese ho?", "check_in", "ur-Latn"),
            ("جن مضامین میں بہتری چاہیے، ان کے تعلیمی وسائل چاہییں۔", "career_resources", "ur"),
            ("Jo subjects behtar karne hain un ke learning resources chahiye.", "career_resources", "ur-Latn"),
            ("Hello! Could you suggest a career path for me?", "career_suggest", "en"),
        )
        for text, intent, language in samples:
            with self.subTest(text=text):
                result = predict_chat_signal(text)
                self.assertEqual((result.intent, result.language), (intent, language))
                self.assertGreater(result.confidence, 0)

    def test_unseen_input_retains_fallback(self):
        self.assertEqual(predict_chat_signal("asdfkjhkjsdfg"), ChatSignal())
        self.assertEqual(predict_chat_signal("最新情報を検索してください"), ChatSignal())
        self.assertIsNone(predict_chat_signal("What is the deadline for scholarships this semester?").intent)

    def test_missing_or_malformed_artifacts_are_optional(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "invalid.json"
            self.assertIsNone(load_chat_intent_model(path))
            path.write_text('{"format": -1, "idf": [], "char_weight": 0}', encoding="utf-8")
            load_chat_intent_model.cache_clear()
            self.assertIsNone(load_chat_intent_model(path))

    def test_same_normalized_utterance_cannot_cross_scenario_splits(self):
        data = json.loads(DATASET_PATH.read_text(encoding="utf-8"))
        case = data["cases"][0]
        data["cases"].append({
            **case,
            "group_id": "duplicate",
            "split": "test",
            "messages": {**case["messages"], "en": "  HI THERE.... "},
        })
        with self.assertRaisesRegex(ValueError, "duplicate normalized message"):
            load_examples(data)
