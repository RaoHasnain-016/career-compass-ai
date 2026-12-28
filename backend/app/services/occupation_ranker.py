"""Serve the fitted ESCO skill-to-occupation retrieval model without training dependencies."""

from collections import defaultdict
from functools import lru_cache
import gzip
import json
import logging
from pathlib import Path


MODEL_PATH = Path(__file__).resolve().parents[2] / "ml" / "models" / "esco_ranker.json.gz"
CATALOG_VERSION = "1.2.1"
MODEL_VERSION = "esco-1.2.1-pairwise-v2"
logger = logging.getLogger(__name__)


@lru_cache(maxsize=1)
def load_model():
    try:
        with gzip.open(MODEL_PATH, "rt", encoding="utf-8") as stream:
            model = json.load(stream)
        if (
            not isinstance(model, dict) or model.get("version") != MODEL_VERSION
            or not isinstance(model.get("ids"), list) or not model["ids"]
            or not isinstance(model.get("index"), dict) or not model["index"]
        ):
            raise ValueError("Invalid occupation ranker artifact")
        return model
    except (OSError, EOFError, ValueError) as exc:
        logger.warning("Trained occupation ranking unavailable (%s).", type(exc).__name__)
        return None


def phrase_key(words):
    return "@" + " ".join(words)


def rank_terms(terms, model=None):
    """Return relative relevance and contributing profile signals by ESCO occupation ID."""
    if not terms:
        return {}
    model = load_model() if model is None else model
    if model is None:
        return {}
    scores = defaultdict(float)
    evidence = defaultdict(list)
    mass = 0.0
    for term in sorted(terms):
        entry = model["index"].get(term)
        if entry is None:
            continue
        rarity, postings = entry
        mass += rarity
        for offset in range(0, len(postings), 2):
            position, strength = postings[offset:offset + 2]
            contribution = rarity * strength / 1000
            scores[position] += contribution
            evidence[position].append((contribution, term.removeprefix("@")))
    return {
        model["ids"][position]: (total / mass, list(dict.fromkeys(
            word for _, word in sorted(evidence[position], reverse=True)
        ))[:8])
        for position, total in scores.items()
    }
