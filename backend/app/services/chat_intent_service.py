"""Predict a conversation intent and language using the bundled local model."""

from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
import json
from math import isfinite, sqrt
from pathlib import Path
import re
import unicodedata


MODEL_PATH = Path(__file__).resolve().parents[2] / "ml" / "models" / "chat_intent.json"
MODEL_FORMAT = 1
INTENTS = (
    "career_suggest", "career_compare", "career_detail", "career_resources", "greeting", "check_in",
    "thanks", "goodbye", "capabilities", "general", "other",
)
LANGUAGES = ("en", "ur", "ur-Latn")
_ARABIC_LETTERS = str.maketrans("\u064a\u0649\u0643", "\u06cc\u06cc\u06a9")
_ARABIC_MARKS = re.compile(r"[\u0640\u064b-\u065f\u0670\u200c\u200d]")
_WORD = re.compile(r"[^\W_]+")


def word_tokens(text):
    normalized = unicodedata.normalize("NFKC", text[:1024]).casefold().translate(_ARABIC_LETTERS)
    return _WORD.findall(_ARABIC_MARKS.sub("", normalized))


def text_features(text, char_weight):
    tokens = word_tokens(text)
    features = Counter({"w:" + word: 1.0 for word in tokens})
    features.update({"p:" + first + " " + second: 1.0 for first, second in zip(tokens, tokens[1:])})
    if char_weight:
        for word in dict.fromkeys(tokens):
            padded = f"^{word}$"
            for width in (2, 3, 4):
                for index in range(len(padded) - width + 1):
                    features["c:" + padded[index:index + width]] = char_weight
    return features


def unit_vector(values):
    norm = sqrt(sum(value * value for value in values.values()))
    return {key: value / norm for key, value in values.items()} if norm else {}


def feature_vector(features, idf):
    return unit_vector({key: value * idf[key] for key, value in features.items() if key in idf})


@dataclass(frozen=True)
class ChatSignal:
    intent: str | None = None
    language: str | None = None
    confidence: float = 0.0


@dataclass(frozen=True)
class ClassificationHead:
    centroids: dict[str, dict[str, float]]
    min_similarity: float
    min_margin: float

    def scores(self, features):
        return sorted(
            ((sum(centroid.get(key, 0) * value for key, value in features.items()), label)
             for label, centroid in self.centroids.items()),
            reverse=True,
        )

    def select(self, scores):
        (best, label), (second, _) = scores[:2]
        if best < self.min_similarity or best - second <= self.min_margin:
            return None, 0.0
        return label, best


@dataclass(frozen=True)
class ChatIntentModel:
    idf: dict[str, float]
    char_weight: float
    intent: ClassificationHead
    language: ClassificationHead

    def predict(self, text):
        features = feature_vector(text_features(text, self.char_weight), self.idf)
        intent, confidence = self.intent.select(self.intent.scores(features))
        language, _ = self.language.select(self.language.scores(features))
        if intent == "other":
            intent, confidence = None, 0.0
        return ChatSignal(intent, language, confidence)


def _head(data, labels, vocabulary):
    centroids = data["centroids"]
    floor, margin = data["min_similarity"], data["min_margin"]
    if (
        set(centroids) != set(labels)
        or not all(isfinite(value) and 0 <= value <= 1 for value in (floor, margin))
        or any(
            not vector or any(key not in vocabulary or not isfinite(value) or abs(value) > 1.000001
                              for key, value in vector.items())
            for vector in centroids.values()
        )
    ):
        raise ValueError("Invalid chatbot classification head.")
    return ClassificationHead(centroids, floor, margin)


@lru_cache(maxsize=1)
def load_chat_intent_model(path=MODEL_PATH):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        vocabulary, weight = data["idf"], data["char_weight"]
        if (
            data["format"] != MODEL_FORMAT or not vocabulary or not 0 <= weight <= 1
            or any(not isfinite(value) or value <= 0 for value in vocabulary.values())
        ):
            raise ValueError("Invalid chatbot classification model.")
        return ChatIntentModel(
            vocabulary, weight, _head(data["intent"], INTENTS, vocabulary),
            _head(data["language"], LANGUAGES, vocabulary),
        )
    except (OSError, ValueError, TypeError, AttributeError, KeyError):
        return None


def predict_chat_signal(text):
    model = load_chat_intent_model()
    return model.predict(text) if model and text else ChatSignal()
