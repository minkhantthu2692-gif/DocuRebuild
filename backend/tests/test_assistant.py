"""Assistant chat, streaming, cache and language-policy tests."""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.services import assistant as assistant_service
from tests.conftest import upload_pages
from tests.test_ai_byok import (  # noqa: F401 - fixture imported for pytest
    _configure,
    _create_connection,
    _test,
    stub_ai,
)


def _configured(client: TestClient, stub_ai) -> dict:
    connection = _create_connection(client, base_url=stub_ai.base_url_v1)
    _test(client, connection)
    _configure(client, connection, task="assistant_chat", model_id="text-large")
    return connection


def _session(client: TestClient, project_id: str, language: str = "en") -> dict:
    response = client.post(
        f"/api/projects/{project_id}/assistant/sessions",
        json={"language": language},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _events(client: TestClient, project_id: str, session_id: str, payload: dict) -> list[dict]:
    with client.stream(
        "POST",
        f"/api/projects/{project_id}/assistant/sessions/{session_id}/messages",
        json=payload,
    ) as response:
        assert response.status_code == 200, response.text
        events = [
            json.loads(line[len("data: ") :])
            for line in response.iter_lines()
            if line.startswith("data: ")
        ]
    return events


def _reply(events: list[dict]) -> str:
    return "".join(event.get("text", "") for event in events if event["type"] == "delta")


def _chat_calls(stub_ai) -> int:
    return sum(1 for path in stub_ai.state.paths if path == "/v1/chat/completions")


def test_assistant_streams_persists_and_records_usage(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    session = _session(client, project["id"])
    events = _events(
        client,
        project["id"],
        session["id"],
        {"content": "Summarize this document", "language": "en"},
    )

    meta = next(event for event in events if event["type"] == "meta")
    assert meta["cached"] is False
    assert meta["provider"] == "openai_compatible"
    assert meta["model"] == "text-large"
    assert _reply(events) == "Hello world"
    done = events[-1]
    assert done["type"] == "done"
    assert done["input_tokens"] == 10
    assert done["output_tokens"] == 20
    assert done["message"]["content"] == "Hello world"
    assert done["message"]["cached"] is False

    listed = client.get(
        f"/api/projects/{project['id']}/assistant/sessions/{session['id']}/messages"
    )
    assert listed.status_code == 200, listed.text
    messages = listed.json()["messages"]
    assert [message["role"] for message in messages] == ["user", "assistant"]
    assert messages[0]["content"] == "Summarize this document"
    assert messages[1]["content"] == "Hello world"

    # A persisted session is offered with its first question as the preview.
    sessions = client.get(
        f"/api/projects/{project['id']}/assistant/sessions"
    ).json()["sessions"]
    assert sessions[0]["title"] == "Summarize this document"
    assert sessions[0]["preview"] == "Summarize this document"
    assert sessions[0]["message_count"] == 2

    usage = client.get("/api/ai/usage").json()
    assert usage["used"] == 1
    assert usage["recent"][0]["task"] == "assistant_chat"
    assert usage["recent"][0]["project_id"] == project["id"]


def test_assistant_reuses_a_similar_cached_answer_and_bypasses_on_request(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    first_session = _session(client, project["id"])
    first = _events(
        client,
        project["id"],
        first_session["id"],
        {
            "content": "Summarize this document",
            "language": "en",
            "allow_ai_match": False,
        },
    )
    assert first[-1]["cached"] is False
    calls_after_first = _chat_calls(stub_ai)

    # A different session has the same empty conversation context, so a
    # reworded question can safely reuse the earlier answer.
    second_session = _session(client, project["id"])
    second = _events(
        client,
        project["id"],
        second_session["id"],
        {
            "content": "Could you summarize this document?",
            "language": "en",
            "allow_ai_match": False,
        },
    )
    assert second[0]["cached"] is True
    assert second[0]["cache_mode"] == "local"
    assert second[0]["cache_score"] >= 0.9
    assert _reply(second) == "Hello world"
    assert _chat_calls(stub_ai) == calls_after_first

    cached_messages = client.get(
        f"/api/projects/{project['id']}/assistant/sessions/{second_session['id']}/messages"
    ).json()["messages"]
    assert cached_messages[-1]["cached"] is True
    assert cached_messages[-1]["cache_id"]

    # "Retry with Real AI" bypasses the cache but still refreshes the stored answer.
    stub_ai.state.chat_stream_parts = ["Fresh", " answer"]
    fresh = _events(
        client,
        project["id"],
        second_session["id"],
        {
            "content": "Could you summarize this document?",
            "language": "en",
            "bypass_cache": True,
            "regenerate": True,
            "allow_ai_match": False,
        },
    )
    assert fresh[0]["cached"] is False
    assert _reply(fresh) == "Fresh answer"
    assert _chat_calls(stub_ai) == calls_after_first + 1
    messages = client.get(
        f"/api/projects/{project['id']}/assistant/sessions/{second_session['id']}/messages"
    ).json()["messages"]
    assert [message["role"] for message in messages] == ["user", "assistant"]
    assert messages[-1]["content"] == "Fresh answer"


def test_assistant_never_returns_a_cached_answer_for_an_unrelated_question(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    first_session = _session(client, project["id"])
    _events(
        client,
        project["id"],
        first_session["id"],
        {"content": "Summarize this document", "language": "en", "allow_ai_match": False},
    )
    calls = _chat_calls(stub_ai)
    second_session = _session(client, project["id"])
    events = _events(
        client,
        project["id"],
        second_session["id"],
        {
            "content": "What is the capital of France?",
            "language": "en",
            "allow_ai_match": False,
        },
    )
    assert events[0]["cached"] is False
    assert _reply(events) == "Hello world"
    assert _chat_calls(stub_ai) == calls + 1


def test_assistant_cache_is_separated_by_attachment_and_language(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    base = {
        "content": "Summarize this document",
        "language": "en",
        "allow_ai_match": False,
    }
    session_a = _session(client, project["id"])
    _events(client, project["id"], session_a["id"], base)
    calls = _chat_calls(stub_ai)

    # Same words, different language preference: a fresh answer is requested.
    session_b = _session(client, project["id"], language="my")
    burmese = _events(
        client,
        project["id"],
        session_b["id"],
        {**base, "language": "my"},
    )
    assert burmese[0]["cached"] is False

    # Same words and language, but a different attachment: also a miss.
    session_c = _session(client, project["id"])
    attachment = _events(
        client,
        project["id"],
        session_c["id"],
        {
            **base,
            "attachments": [{"name": "notes.txt", "size": 5, "text": "other"}],
        },
    )
    assert attachment[0]["cached"] is False
    assert _chat_calls(stub_ai) == calls + 2


def test_ai_assisted_match_sends_only_bounded_candidates(
    client: TestClient, project: dict, monkeypatch
) -> None:
    from app.services import ai_router

    project_dir = Path(project["directory"])
    assistant_service.store_cache_entry(
        project_dir,
        question="write a concise overview of this document",
        language="en",
        attachment_key="",
        context_key="",
        model_key="connection:model",
        response="CACHED ANSWER",
        provider="openai_compatible",
        model="text-large",
    )
    captured: dict = {}
    usage_calls: list[str] = []

    def fake_complete(session, task, **kwargs):
        usage_calls.append(task)
        captured.update(kwargs)
        return SimpleNamespace(data=(1, 0.94))

    monkeypatch.setattr(ai_router, "complete", fake_complete)
    entry, score, mode = assistant_service.find_cache_match(
        project_dir,
        question="summarize this document",
        language="en",
        attachment_key="",
        context_key="",
        model_key="connection:model",
        allow_ai_match=True,
        app_session=object(),  # the fake router never uses it
    )
    assert entry is not None
    assert entry["response"] == "CACHED ANSWER"
    assert mode == "ai"
    assert 0.0 < score < assistant_service.CACHE_SIMILARITY_THRESHOLD
    assert usage_calls == ["assistant_chat"]

    sent = json.loads(captured["user_text"])
    assert len(sent["candidates"]) == 1
    assert sent["candidates"][0]["question"].startswith("write a concise")
    assert "CACHED ANSWER" not in captured["user_text"]
    assert "response" not in captured["user_text"]

    # Low confidence is a miss, and the caller falls back to a normal request.
    monkeypatch.setattr(
        ai_router, "complete", lambda *_args, **_kwargs: SimpleNamespace(data=(1, 0.4))
    )
    entry, _score, mode = assistant_service.find_cache_match(
        project_dir,
        question="summarize this document",
        language="en",
        attachment_key="",
        context_key="",
        model_key="connection:model",
        allow_ai_match=True,
        app_session=object(),
    )
    assert entry is None
    assert mode == "none"


def test_cache_ranking_exact_similar_and_unrelated() -> None:
    entries = [
        {"id": "1", "question": "How do I solve this equation?", "normalized": "how do i solve this equation?"},
        {"id": "2", "question": "What is the capital of France?", "normalized": "what is the capital of france?"},
    ]
    ranked = assistant_service.rank_cache_entries("How can I solve this equation?", entries)
    assert ranked[0][0]["id"] == "1"
    assert ranked[0][1] > assistant_service.CACHE_SIMILARITY_THRESHOLD
    unrelated = assistant_service.rank_cache_entries("Explain quantum tunnelling", entries)
    assert unrelated[0][1] < assistant_service.CACHE_SIMILARITY_THRESHOLD
    exact = assistant_service.rank_cache_entries("what is the capital of france?", entries)
    assert exact[0][0]["id"] == "2"
    assert exact[0][1] == 1.0


def test_language_preference_yields_to_an_explicit_instruction() -> None:
    burmese_preference = assistant_service.build_system_prompt(
        "my", "Explain in English, please.", has_attachments=True
    )
    assert "preferred response language is Burmese" in burmese_preference
    assert "explicitly asks for English" in burmese_preference
    assert "overrides the saved preference" in burmese_preference
    assert "attached files" in burmese_preference

    english_preference = assistant_service.build_system_prompt(
        "en", "ဒါကို မြန်မာလို ရှင်းပြပါ"
    )
    assert "preferred response language is English" in english_preference
    assert "explicitly asks for Burmese" in english_preference

    plain = assistant_service.build_system_prompt("en", "Explain the integral.")
    assert "overrides the saved preference" not in plain
    assert "Preserve technical terms, code and mathematical expressions" in plain


def test_cache_identity_uses_the_effective_reply_language(
    client: TestClient, project: dict
) -> None:
    project_dir = Path(project["directory"])
    assistant_service.store_cache_entry(
        project_dir,
        question="Explain this section",
        language="my",
        attachment_key="",
        context_key="",
        model_key="connection:model",
        response="မြန်မာ အဖြေ",
        provider="openai_compatible",
        model="text-large",
    )
    entry, _score, _mode = assistant_service.find_cache_match(
        project_dir,
        question="Explain this section",
        language="en",
        attachment_key="",
        context_key="",
        model_key="connection:model",
        allow_ai_match=False,
    )
    assert entry is None

    # The service records an explicit request under the language it will answer in.
    prepared = assistant_service.prepare_send(
        project_dir,
        assistant_service.create_session(project_dir)["id"],
        content="Explain this section in English",
        language="my",
        attachments=[],
        document_text=None,
        regenerate=False,
        model_key="connection:model",
        connection_id="connection",
        model_id="model",
        allow_ai_match=False,
    )
    assert prepared["cache_language"] == "en"


def test_language_policy_uses_myanmar_script_safely() -> None:
    assert assistant_service.explicit_language_request("Answer in English") == "en"
    assert assistant_service.explicit_language_request("မြန်မာလို ဖြေပါ") == "my"
    assert assistant_service.explicit_language_request("Summarize this") is None
    with pytest.raises(Exception):
        assistant_service.build_system_prompt("fr", "hello")


def test_assistant_messages_stay_isolated_from_ocr_suggestions(
    client: TestClient, project: dict, stub_ai
) -> None:
    _configured(client, stub_ai)
    page = upload_pages(client, project["id"], ["assistant-independent.png"])[0]
    session = _session(client, project["id"])
    _events(client, project["id"], session["id"], {"content": "Hello", "language": "en"})
    suggestions = client.get(
        f"/api/projects/{project['id']}/ai-suggestions"
    ).json()["suggestions"]
    assert suggestions == []
    assert page["page_number"] == 1


def test_session_create_rename_delete_and_persistence(
    client: TestClient, project: dict
) -> None:
    first = _session(client, project["id"])
    second = _session(client, project["id"], language="my")
    assert first["language"] == "en"
    assert second["language"] == "my"

    renamed = client.patch(
        f"/api/projects/{project['id']}/assistant/sessions/{first['id']}",
        json={"title": "Chapter review"},
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["title"] == "Chapter review"

    listed = client.get(
        f"/api/projects/{project['id']}/assistant/sessions"
    ).json()["sessions"]
    assert {item["id"] for item in listed} == {first["id"], second["id"]}

    removed = client.delete(
        f"/api/projects/{project['id']}/assistant/sessions/{second['id']}"
    )
    assert removed.status_code == 200, removed.text
    remaining = client.get(
        f"/api/projects/{project['id']}/assistant/sessions"
    ).json()["sessions"]
    assert [item["id"] for item in remaining] == [first["id"]]
    missing = client.get(
        f"/api/projects/{project['id']}/assistant/sessions/{second['id']}/messages"
    )
    assert missing.status_code == 404
    assert missing.json()["detail"]["code"] == "assistant_session_not_found"


def test_attachment_extraction_and_validation(
    client: TestClient, project: dict
) -> None:
    response = client.post(
        f"/api/projects/{project['id']}/assistant/attachments",
        files={"file": ("notes.md", b"# Title\n\nHello *world*", "text/markdown")},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["name"] == "notes.md"
    assert body["text"].startswith("# Title")
    assert body["truncated"] is False

    unsupported = client.post(
        f"/api/projects/{project['id']}/assistant/attachments",
        files={"file": ("scan.exe", b"MZ\x00", "application/octet-stream")},
    )
    assert unsupported.status_code == 422, unsupported.text
    assert unsupported.json()["detail"]["code"] == "assistant_attachment_unsupported"

    empty_pdf = client.post(
        f"/api/projects/{project['id']}/assistant/attachments",
        files={"file": ("blank.pdf", b"%PDF-1.4\n%%EOF", "application/pdf")},
    )
    assert empty_pdf.status_code == 422, empty_pdf.text


def test_cache_can_be_cleared_and_is_bounded(
    client: TestClient, project: dict
) -> None:
    project_dir = Path(project["directory"])
    for index in range(assistant_service.CACHE_MAX_ENTRIES + 3):
        assistant_service.store_cache_entry(
            project_dir,
            question=f"Question number {index}",
            language="en",
            attachment_key="",
            context_key="",
            model_key="connection:model",
            response=f"Answer {index}",
            provider="openai_compatible",
            model="text-large",
        )
    stats = client.get(f"/api/projects/{project['id']}/assistant/cache")
    assert stats.status_code == 200, stats.text
    assert stats.json()["entries"] == assistant_service.CACHE_MAX_ENTRIES
    assert stats.json()["limit"] == assistant_service.CACHE_MAX_ENTRIES
    assert stats.json()["ttl_days"] == assistant_service.CACHE_TTL_DAYS

    cleared = client.delete(f"/api/projects/{project['id']}/assistant/cache")
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["deleted"] == assistant_service.CACHE_MAX_ENTRIES
    assert client.get(
        f"/api/projects/{project['id']}/assistant/cache"
    ).json()["entries"] == 0


def test_assistant_tables_exist_in_the_project_database(
    client: TestClient, project: dict
) -> None:
    from app.db.project_schema import project_db

    with project_db(Path(project["directory"])) as conn:
        tables = {
            row[0]
            for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
        }
    assert {"assistant_sessions", "assistant_messages", "assistant_cache"} <= tables
