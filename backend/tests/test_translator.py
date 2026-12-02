"""Floating translator: streaming, cache identity, history and language policy."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient

from app.services import translator as translator_service
from tests.test_ai_byok import (  # noqa: F401 - fixture imported for pytest
    _configure,
    _create_connection,
    _test,
    stub_ai,
)


def _configured(client: TestClient, stub_ai) -> dict:
    connection = _create_connection(client, base_url=stub_ai.base_url_v1)
    _test(client, connection)
    _configure(client, connection, task="translation", model_id="text-large")
    return connection


def _translate(client: TestClient, project_id: str, payload: dict) -> list[dict]:
    with client.stream(
        "POST",
        f"/api/projects/{project_id}/translator/translate",
        json=payload,
    ) as response:
        assert response.status_code == 200, response.text
        return [
            json.loads(line[len("data: ") :])
            for line in response.iter_lines()
            if line.startswith("data: ")
        ]


def _reply(events: list[dict]) -> str:
    return "".join(
        event.get("text", "") for event in events if event["type"] == "delta"
    )


def _calls(stub_ai) -> int:
    return sum(1 for path in stub_ai.state.paths if path == "/v1/chat/completions")


def test_translation_streams_persists_history_and_reuses_cache(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    payload = {
        "text": "Hello world",
        "source_language": "en",
        "target_language": "my",
        "style": "natural",
    }
    events = _translate(client, project["id"], payload)

    meta = next(event for event in events if event["type"] == "meta")
    assert meta["cached"] is False
    assert meta["cache_mode"] == "miss"
    assert meta["provider"] == "openai_compatible"
    assert meta["model"] == "text-large"
    assert _reply(events) == "Hello world"
    done = events[-1]
    assert done["type"] == "done"
    assert done["cached"] is False
    assert done["entry"]["translated_text"] == "Hello world"
    assert done["entry"]["source_language"] == "en"
    assert done["entry"]["target_language"] == "my"
    assert _calls(stub_ai) == 1

    usage = client.get("/api/ai/usage").json()
    assert usage["recent"][0]["task"] == "translation"
    assert usage["recent"][0]["project_id"] == project["id"]

    history = client.get(
        f"/api/projects/{project['id']}/translator/history"
    ).json()["entries"]
    assert len(history) == 1
    assert history[0]["source_text"] == "Hello world"
    assert history[0]["cached"] is False

    # An identical request is served from the local cache without an AI call.
    second = _translate(client, project["id"], payload)
    cached_meta = next(event for event in second if event["type"] == "meta")
    assert cached_meta["cached"] is True
    assert cached_meta["cache_mode"] == "exact"
    assert _reply(second) == "Hello world"
    assert _calls(stub_ai) == 1
    assert second[-1]["entry"]["cached"] is True
    stats = client.get(f"/api/projects/{project['id']}/translator/cache").json()
    assert stats["entries"] == 1


def test_cache_identity_separates_style_language_and_instructions(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    base = {
        "text": "Article one",
        "source_language": "en",
        "target_language": "my",
        "style": "natural",
    }
    _translate(client, project["id"], base)
    calls = _calls(stub_ai)

    for change in (
        {"style": "formal"},
        {"target_language": "en", "source_language": "my"},
        {"style": "natural", "instructions": "Keep names in English"},
    ):
        events = _translate(client, project["id"], {**base, **change})
        meta = next(event for event in events if event["type"] == "meta")
        assert meta["cached"] is False, change
    assert _calls(stub_ai) == calls + 3


def test_normalized_match_reuses_case_and_whitespace_differences(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    _translate(
        client,
        project["id"],
        {
            "text": "A  quiet   street",
            "source_language": "en",
            "target_language": "my",
        },
    )
    calls = _calls(stub_ai)

    events = _translate(
        client,
        project["id"],
        {
            "text": "a quiet street",
            "source_language": "en",
            "target_language": "my",
        },
    )
    meta = next(event for event in events if event["type"] == "meta")
    assert meta["cache_mode"] == "normalized"
    assert _calls(stub_ai) == calls


def test_similar_text_is_not_reused_and_bypass_forces_a_real_request(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    payload = {
        "text": "The museum opens at nine in the morning.",
        "source_language": "en",
        "target_language": "my",
    }
    _translate(client, project["id"], payload)
    calls = _calls(stub_ai)

    # A meaningfully different sentence must not reuse the cached translation.
    changed = _translate(
        client,
        project["id"],
        {**payload, "text": "The museum is closed on public holidays."},
    )
    assert next(e for e in changed if e["type"] == "meta")["cache_mode"] == "miss"

    # Retry with real AI bypasses even an exact cache hit.
    forced = _translate(
        client,
        project["id"],
        {**payload, "bypass_cache": True},
    )
    meta = next(event for event in forced if event["type"] == "meta")
    assert meta["cached"] is False
    assert meta["cache_mode"] == "miss"
    assert _calls(stub_ai) == calls + 2


def test_auto_detect_reports_burmese_and_rejects_same_language(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    events = _translate(
        client,
        project["id"],
        {
            "text": "မြန်မာစာသား",
            "source_language": "auto",
            "target_language": "en",
        },
    )
    meta = next(event for event in events if event["type"] == "meta")
    assert meta["detected_language"] == "my"
    assert meta["source_language"] == "auto"

    # Latin text is not assumed to be English: the model receives "auto" and
    # detects any of the other ISO 639-1 languages itself.
    latin = _translate(
        client,
        project["id"],
        {
            "text": "Bonjour tout le monde",
            "source_language": "auto",
            "target_language": "en",
        },
    )
    latin_meta = next(event for event in latin if event["type"] == "meta")
    assert latin_meta["detected_language"] == ""

    rejected = client.post(
        f"/api/projects/{project['id']}/translator/translate",
        json={
            "text": "Hello",
            "source_language": "en",
            "target_language": "en",
        },
    )
    assert rejected.status_code == 422, rejected.text
    assert rejected.json()["detail"]["code"] == "translation_same_language"


def test_full_language_catalog_reaches_the_prompt(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    assert len(translator_service.LANGUAGES) == 183
    events = _translate(
        client,
        project["id"],
        {
            "text": "Bonjour, comment allez-vous ?",
            "source_language": "fr",
            "target_language": "de",
        },
    )
    meta = next(event for event in events if event["type"] == "meta")
    assert meta["source_language"] == "fr"
    assert meta["target_language"] == "de"
    assert events[-1]["entry"]["source_language"] == "fr"
    assert events[-1]["entry"]["target_language"] == "de"

    user_text = stub_ai.state.last_payload["messages"][-1]["content"]
    assert "from French into German" in user_text


def test_character_limit_refuses_or_splits_without_truncating(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    text = "a" * 1_200

    # Over the default 1,000-character limit with chunking off: refused, and
    # nothing reaches the provider.
    rejected = client.post(
        f"/api/projects/{project['id']}/translator/translate",
        json={
            "text": text,
            "source_language": "en",
            "target_language": "my",
            "allow_chunking": False,
        },
    )
    assert rejected.status_code == 422, rejected.text
    assert rejected.json()["detail"]["code"] == "translation_limit_exceeded"
    assert _calls(stub_ai) == 0

    # The same text with a custom limit and chunking is split into ordered parts.
    events = _translate(
        client,
        project["id"],
        {
            "text": text,
            "source_language": "en",
            "target_language": "my",
            "character_limit": 500,
            "allow_chunking": True,
        },
    )
    meta = next(event for event in events if event["type"] == "meta")
    assert meta["characters"] == 1_200
    assert meta["character_limit"] == 500
    assert meta["chunks"] == 3
    assert _calls(stub_ai) == 3



def test_split_chunks_keeps_every_character_in_order() -> None:
    text = "".join(chr(0x1000 + (index % 50)) for index in range(1_234))
    chunks = translator_service.split_chunks(text, 300)
    assert len(chunks) == 5
    assert all(len(chunk) <= 300 for chunk in chunks)
    assert "".join(chunks) == text

    short = translator_service.split_chunks("hello", 1_000)
    assert short == ["hello"]


def test_long_text_is_chunked_and_each_chunk_is_cached(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    paragraph = "Sentence about a document. " * 60
    text = "\n\n".join([paragraph, paragraph, paragraph])
    events = _translate(
        client,
        project["id"],
        {"text": text, "source_language": "en", "target_language": "my"},
    )
    meta = next(event for event in events if event["type"] == "meta")
    assert meta["chunks"] > 1
    assert meta["cached_chunks"] == 0
    assert _calls(stub_ai) > 1
    assert len(_reply(events)) > 0

    calls = _calls(stub_ai)
    repeat = _translate(
        client,
        project["id"],
        {"text": text, "source_language": "en", "target_language": "my"},
    )
    meta = next(event for event in repeat if event["type"] == "meta")
    assert meta["cached"] is True
    assert _calls(stub_ai) == calls


def test_history_search_delete_and_clear_caches_independently(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    _translate(
        client,
        project["id"],
        {"text": "First document", "source_language": "en", "target_language": "my"},
    )
    _translate(
        client,
        project["id"],
        {"text": "Second letter", "source_language": "en", "target_language": "my"},
    )
    entries = client.get(
        f"/api/projects/{project['id']}/translator/history"
    ).json()["entries"]
    assert len(entries) == 2

    found = client.get(
        f"/api/projects/{project['id']}/translator/history?query=letter"
    ).json()["entries"]
    assert [entry["source_text"] for entry in found] == ["Second letter"]

    deleted = client.delete(
        f"/api/projects/{project['id']}/translator/history/{entries[0]['id']}"
    )
    assert deleted.status_code == 200, deleted.text
    remaining = client.get(
        f"/api/projects/{project['id']}/translator/history"
    ).json()["entries"]
    assert len(remaining) == 1

    cleared_history = client.delete(
        f"/api/projects/{project['id']}/translator/history"
    )
    assert cleared_history.json()["deleted"] == 1

    # History clearing never touches the translation cache.
    stats = client.get(f"/api/projects/{project['id']}/translator/cache").json()
    assert stats["entries"] == 2
    cleared_cache = client.delete(
        f"/api/projects/{project['id']}/translator/cache"
    )
    assert cleared_cache.json()["deleted"] == 2
    assert client.get(
        f"/api/projects/{project['id']}/translator/cache"
    ).json()["entries"] == 0
