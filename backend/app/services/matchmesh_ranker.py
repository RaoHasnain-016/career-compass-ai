"""Validate and evaluate the bundled MatchMesh learning-to-rank model."""

from dataclasses import dataclass
from functools import lru_cache
import json
import logging
from math import exp, isfinite
from pathlib import Path


CHANNELS = ("subjects", "skills", "interests", "direction")
CORE_FEATURES = tuple(
    f"{channel}_{feature}"
    for channel in CHANNELS
    for feature in ("direct", "expanded", "description", "grounded_signal_fraction")
) + ("direction_title", "strongest_direct", "evidence_coverage", "multi_signal_support")
FEATURE_NAMES = CORE_FEATURES + tuple(f"school_{name}" for name in CORE_FEATURES)
FEATURE_VERSION = 2
MODEL_PATH = Path(__file__).resolve().parents[2] / "ml" / "models" / "matchmesh_ranker.json"
logger = logging.getLogger(__name__)


def sigmoid(value):
    return 1 / (1 + exp(-max(-40, min(40, value))))


@dataclass(frozen=True)
class MatchMeshRanker:
    weights: tuple[float, ...]
    intercept: float
    minimum_fit: float
    version: str

    def predict(self, features):
        return sigmoid(self.intercept + sum(weight * value for weight, value in zip(self.weights, features, strict=True)))


@lru_cache(maxsize=1)
def load_matchmesh_ranker(catalog_digest, path=MODEL_PATH):
    """Return no predictor for a missing, stale, or incompatible artifact."""
    try:
        artifact = json.loads(path.read_text(encoding="utf-8"))
        if (
            artifact["feature_version"] != FEATURE_VERSION
            or artifact["features"] != list(FEATURE_NAMES)
            or artifact["catalog_sha256"] != catalog_digest
        ):
            raise ValueError("Model artifact does not match this catalog and feature schema.")
        weights = tuple(float(weight) for weight in artifact["weights"])
        intercept = float(artifact["intercept"])
        minimum_fit = float(artifact["minimum_fit"])
        if len(weights) != len(FEATURE_NAMES) or not all(map(isfinite, (*weights, intercept, minimum_fit))):
            raise ValueError("Model artifact contains invalid coefficients.")
        if not (0 < minimum_fit < 1) or not artifact["model_version"]:
            raise ValueError("Model artifact contains invalid metadata.")
        return MatchMeshRanker(weights, intercept, minimum_fit, str(artifact["model_version"]))
    except (OSError, ValueError, TypeError, KeyError) as exc:
        logger.warning("MatchMesh trained ranking unavailable (%s).", type(exc).__name__)
        return None
