"""Text reconstruction: streaming, cache identity, history and limits."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient

from app.services import reconstruction as reconstruction_service
from tests.conftest import upload_pages
from tests.test_ai_byok import (  # noqa: F401 - fixture imported for pytest
    _configure,
    _create_connection,
    _test,
    stub_ai,
)


def _configured(client: TestClient, stub_ai, model_id: str = "text-large") -> dict:
    connection = _create_connection(client, base_url=stub_ai.base_url_v1)
    _test(client, connection)
    _configure(client, connection, task="reconstruction", model_id=model_id)
    return connection


def _reconstruct(client: TestClient, project_id: str, payload: dict) -> list[dict]:
    with client.stream(
        "POST",
        f"/api/projects/{project_id}/reconstruction/reconstruct",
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


def test_reconstruction_streams_persists_history_and_reuses_cache(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    payload = {"text": "Helo wrld", "mode": "accurate"}
    events = _reconstruct(client, project["id"], payload)

    meta = next(event for event in events if event["type"] == "meta")
    assert meta["cached"] is False
    assert meta["cache_mode"] == "miss"
    assert meta["mode"] == "accurate"
    assert meta["provider"] == "openai_compatible"
    assert meta["model"] == "text-large"
    assert meta["chunks"] == 1
    assert _reply(events) == "Hello world"
    done = events[-1]
    assert done["type"] == "done"
    assert done["cached"] is False
    assert done["entry"]["reconstructed_text"] == "Hello world"
    assert done["entry"]["mode"] == "accurate"
    assert _calls(stub_ai) == 1

    usage = client.get("/api/ai/usage").json()
    assert usage["recent"][0]["task"] == "reconstruction"
    assert usage["recent"][0]["project_id"] == project["id"]

    history = client.get(
        f"/api/projects/{project['id']}/reconstruction/history"
    ).json()["entries"]
    assert len(history) == 1
    assert history[0]["source_text"] == "Helo wrld"
    assert history[0]["cached"] is False

    second = _reconstruct(client, project["id"], payload)
    cached_meta = next(event for event in second if event["type"] == "meta")
    assert cached_meta["cached"] is True
    assert cached_meta["cache_mode"] == "exact"
    assert _reply(second) == "Hello world"
    assert _calls(stub_ai) == 1
    assert second[-1]["entry"]["cached"] is True
    stats = client.get(f"/api/projects/{project['id']}/reconstruction/cache").json()
    assert stats["entries"] == 1


def test_cache_identity_separates_mode_instructions_and_context(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    base = {"text": "Article one", "mode": "accurate"}
    _reconstruct(client, project["id"], base)
    calls = _calls(stub_ai)

    for change in (
        {"mode": "grammar"},
        {"mode": "accurate", "instructions": "Keep names unchanged"},
        {"mode": "accurate", "context": "The next paragraph mentions Article two."},
    ):
        events = _reconstruct(client, project["id"], {**base, **change})
        meta = next(event for event in events if event["type"] == "meta")
        assert meta["cached"] is False, change
    assert _calls(stub_ai) == calls + 3


def test_source_verification_requires_an_open_page(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    response = client.post(
        f"/api/projects/{project['id']}/reconstruction/reconstruct",
        json={"text": "Helo", "source_verification": True},
    )
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "reconstruction_source_required"


def test_source_verification_rejects_a_text_only_model(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    page = upload_pages(client, project["id"], ["source.png"])[0]
    response = client.post(
        f"/api/projects/{project['id']}/reconstruction/reconstruct",
        json={
            "text": "Helo",
            "source_verification": True,
            "source_page_id": page["id"],
        },
    )
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "ai_model_missing_vision"


def test_source_verification_sends_active_page_and_separates_cache(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai, model_id="vision-large")
    first_page, second_page = upload_pages(
        client, project["id"], ["page-one.png", "page-two.png"]
    )
    payload = {
        "text": "Helo wrld",
        "mode": "accurate",
        "source_verification": True,
        "source_page_id": first_page["id"],
    }
    events = _reconstruct(client, project["id"], payload)
    meta = next(event for event in events if event["type"] == "meta")
    assert meta["source_verification"] is True
    assert meta["source_page_id"] == first_page["id"]
    assert meta["source_page_number"] == first_page["page_number"]
    assert _reply(events) == "Hello world"
    assert _calls(stub_ai) == 1

    content = stub_ai.state.last_payload["messages"][-1]["content"]
    assert isinstance(content, list)
    image_part = next(part for part in content if part["type"] == "image_url")
    assert image_part["image_url"]["url"].startswith("data:image/jpeg;base64,")

    cached = _reconstruct(client, project["id"], payload)
    cached_meta = next(event for event in cached if event["type"] == "meta")
    assert cached_meta["cached"] is True
    assert cached_meta["source_page_id"] == first_page["id"]
    assert _calls(stub_ai) == 1

    other_page = _reconstruct(
        client,
        project["id"],
        {**payload, "source_page_id": second_page["id"]},
    )
    other_meta = next(event for event in other_page if event["type"] == "meta")
    assert other_meta["cached"] is False
    assert other_meta["source_page_number"] == second_page["page_number"]
    assert _calls(stub_ai) == 2

    without_source = _reconstruct(
        client,
        project["id"],
        {"text": payload["text"], "mode": payload["mode"]},
    )
    plain_meta = next(event for event in without_source if event["type"] == "meta")
    assert plain_meta["cached"] is False
    assert plain_meta["source_verification"] is False
    assert _calls(stub_ai) == 3


def test_normalized_match_and_conservative_similar_reuse(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    base = "The quiet museum opens at nine every weekday morning time."
    _reconstruct(client, project["id"], {"text": base, "mode": "accurate"})
    calls = _calls(stub_ai)

    normalized = _reconstruct(
        client,
        project["id"],
        {"text": f"  {base.upper()}  ", "mode": "accurate"},
    )
    assert next(
        event for event in normalized if event["type"] == "meta"
    )["cache_mode"] == "normalized"
    assert _calls(stub_ai) == calls

    near = _reconstruct(
        client,
        project["id"],
        {
            "text": base[:-1] + "!",
            "mode": "accurate",
            "allow_similar": True,
        },
    )
    assert next(event for event in near if event["type"] == "meta")[
        "cache_mode"
    ] == "similar"
    assert _calls(stub_ai) == calls

    different = _reconstruct(
        client,
        project["id"],
        {
            "text": "The market closes early on Sundays.",
            "mode": "accurate",
            "allow_similar": True,
        },
    )
    assert next(event for event in different if event["type"] == "meta")[
        "cache_mode"
    ] == "miss"
    assert _calls(stub_ai) == calls + 1


def test_bypass_cache_forces_a_real_request(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    payload = {"text": "Damaged sentence", "mode": "accurate"}
    _reconstruct(client, project["id"], payload)
    calls = _calls(stub_ai)

    forced = _reconstruct(
        client, project["id"], {**payload, "bypass_cache": True}
    )
    meta = next(event for event in forced if event["type"] == "meta")
    assert meta["cached"] is False
    assert meta["cache_mode"] == "miss"
    assert _calls(stub_ai) == calls + 1


def test_character_limit_refuses_or_splits_without_truncating(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    text = "a" * 1_200

    rejected = client.post(
        f"/api/projects/{project['id']}/reconstruction/reconstruct",
        json={
            "text": text,
            "mode": "accurate",
            "allow_chunking": False,
        },
    )
    assert rejected.status_code == 422, rejected.text
    assert rejected.json()["detail"]["code"] == "reconstruction_limit_exceeded"
    assert _calls(stub_ai) == 0

    events = _reconstruct(
        client,
        project["id"],
        {
            "text": text,
            "mode": "accurate",
            "character_limit": 500,
            "allow_chunking": True,
        },
    )
    meta = next(event for event in events if event["type"] == "meta")
    assert meta["characters"] == 1_200
    assert meta["character_limit"] == 500
    assert meta["chunks"] == 3
    assert _calls(stub_ai) == 3
    assert _reply(events) == "\n\n".join(["Hello world"] * 3)


def test_validation_rejects_empty_and_out_of_range_input(
    client: TestClient, project: dict
) -> None:
    base = f"/api/projects/{project['id']}/reconstruction/reconstruct"

    empty = client.post(base, json={"text": "   "})
    assert empty.status_code == 422
    assert empty.json()["detail"]["code"] == "reconstruction_empty"

    too_long = client.post(base, json={"text": "a" * 20_001})
    assert too_long.status_code == 422

    instructions = client.post(
        base, json={"text": "Hello", "instructions": "x" * 501}
    )
    assert instructions.status_code == 422

    context = client.post(base, json={"text": "Hello", "context": "x" * 8_001})
    assert context.status_code == 422


def test_context_is_used_in_the_prompt_but_not_in_the_result(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    events = _reconstruct(
        client,
        project["id"],
        {
            "text": "The [unclear] was signed in 1999.",
            "mode": "context",
            "context": "Section 4 describes the treaty signed in 1999.",
        },
    )
    meta = next(event for event in events if event["type"] == "meta")
    assert meta["context_characters"] == len(
        "Section 4 describes the treaty signed in 1999."
    )
    assert _reply(events) == "Hello world"
    user_text = stub_ai.state.last_payload["messages"][-1]["content"]
    assert "Section 4 describes the treaty signed in 1999." in user_text
    assert events[-1]["entry"]["context_text"] == (
        "Section 4 describes the treaty signed in 1999."
    )


def test_history_search_delete_and_clear_caches_independently(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    _reconstruct(client, project["id"], {"text": "First document"})
    _reconstruct(client, project["id"], {"text": "Second letter"})
    entries = client.get(
        f"/api/projects/{project['id']}/reconstruction/history"
    ).json()["entries"]
    assert len(entries) == 2

    found = client.get(
        f"/api/projects/{project['id']}/reconstruction/history?query=letter"
    ).json()["entries"]
    assert [entry["source_text"] for entry in found] == ["Second letter"]

    deleted = client.delete(
        f"/api/projects/{project['id']}/reconstruction/history/{entries[0]['id']}"
    )
    assert deleted.status_code == 200, deleted.text
    remaining = client.get(
        f"/api/projects/{project['id']}/reconstruction/history"
    ).json()["entries"]
    assert len(remaining) == 1

    cleared_history = client.delete(
        f"/api/projects/{project['id']}/reconstruction/history"
    )
    assert cleared_history.json()["deleted"] == 1

    stats = client.get(f"/api/projects/{project['id']}/reconstruction/cache").json()
    assert stats["entries"] == 2
    cleared_cache = client.delete(
        f"/api/projects/{project['id']}/reconstruction/cache"
    )
    assert cleared_cache.json()["deleted"] == 2
    assert client.get(
        f"/api/projects/{project['id']}/reconstruction/cache"
    ).json()["entries"] == 0


def test_split_chunks_keeps_every_character_in_order() -> None:
    text = "".join(chr(0x1000 + (index % 50)) for index in range(1_234))
    chunks = reconstruction_service.split_chunks(text, 300)
    assert len(chunks) == 5
    assert all(len(chunk) <= 300 for chunk in chunks)
    assert "".join(chunks) == text

    assert reconstruction_service.split_chunks("hello", 1_000) == ["hello"]


def test_source_region_uses_matching_ocr_blocks() -> None:
    latest = {
        "status": "succeeded",
        "stale": False,
        "blocks": [
            {
                "text": "Helo wrld",
                "x": 100,
                "y": 200,
                "width": 320,
                "height": 40,
            },
            {
                "text": "Unrelated footnote",
                "x": 100,
                "y": 900,
                "width": 200,
                "height": 30,
            },
        ],
    }
    assert reconstruction_service._region_for_text(latest, "Helo wrld") == {
        "x": 100,
        "y": 200,
        "width": 320,
        "height": 40,
    }
    assert (
        reconstruction_service._region_for_text({**latest, "stale": True}, "Helo wrld")
        is None
    )
    assert reconstruction_service._region_for_text(latest, "missing text") is None
