"""Shared text normalisation and conservative reuse matching.

The floating translator and text reconstruction tools both reuse a previous
result only when the source differs by a handful of characters. Nothing here
calls a provider; every check is local and deterministic.
"""

from __future__ import annotations

import difflib
import re
import unicodedata

SIMILARITY_THRESHOLD = 0.98
SIMILARITY_LENGTH_RATIO = 0.12


def normalize_text(value: str) -> str:
    """Fold case, Unicode form and whitespace, keeping every meaningful mark."""
    normalized = unicodedata.normalize("NFKC", value or "").casefold()
    normalized = normalized.replace("\u200b", "")
    return re.sub(r"\s+", " ", normalized).strip()


def similarity_ratio(left: str, right: str) -> float:
    return difflib.SequenceMatcher(a=left, b=right, autojunk=False).ratio()


def similar_text(left: str, right: str) -> bool:
    """True only for texts that differ by a few characters, never a rephrase."""
    if not left or not right:
        return False
    longest = max(len(left), len(right))
    if abs(len(left) - len(right)) / longest > SIMILARITY_LENGTH_RATIO:
        return False
    return similarity_ratio(left, right) >= SIMILARITY_THRESHOLD


def model_key(connection_id: str | None, model_id: str | None) -> str:
    if not connection_id or not model_id:
        return ""
    return f"{connection_id}:{model_id}"
