"""Project-scoped AI assistant endpoints.

Chat replies stream as server-sent events. Conversation storage and cache
matching happen in the project database; the BYOK router owns provider access,
keys, limits and usage. This module never talks to a provider directly and never
imports the OCR workflow.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from fastapi import APIRouter, File, UploadFile, status
from fastapi.responses import StreamingResponse

from app.api.deps import DbSession, ProjectDep
from app.core.errors import AppError
from app.db.models import AiConnection
from app.db.session import get_session_factory
from app.schemas.assistant import (
    AssistantAttachmentOut,
    AssistantCacheClearOut,
    AssistantCacheOut,
    AssistantMessageOut,
    AssistantMessagesOut,
    AssistantSendIn,
    AssistantSessionCreate,
    AssistantSessionOut,
    AssistantSessionPatch,
    AssistantSessionsOut,
)
from app.services import ai_router
from app.services import assistant as assistant_service
from app.services import projects as project_service
from app.services.projects import touch_project

logger = logging.getLogger(__name__)

router = APIRouter(tags=["assistant"])

_SSE_HEADERS = {
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
    "Connection": "keep-alive",
}
_MAX_TOTAL_ATTACHMENT_TEXT = 120_000


def _sse(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _directory(project) -> Any:
    return project_service.ensure_project_storage(project)


def _check_attachment_text(attachments: list[Any]) -> list[dict[str, Any]]:
    total = 0
    cleaned: list[dict[str, Any]] = []
    for item in attachments:
        total += len(item.text)
        cleaned.append({"name": item.name, "size": item.size, "text": item.text})
    if total > _MAX_TOTAL_ATTACHMENT_TEXT:
        raise AppError(
            422,
            "assistant_attachments_too_large",
            "The attached text is too large for one message. Remove a file or attach a shorter one.",
        )
    return cleaned


@router.get(
    "/projects/{project_id}/assistant/sessions",
    response_model=AssistantSessionsOut,
)
def list_assistant_sessions(project: ProjectDep) -> dict[str, Any]:
    return {"sessions": assistant_service.list_sessions(_directory(project))}


@router.post(
    "/projects/{project_id}/assistant/sessions",
    response_model=AssistantSessionOut,
    status_code=status.HTTP_201_CREATED,
)
def create_assistant_session(
    project: ProjectDep, payload: AssistantSessionCreate | None = None
) -> dict[str, Any]:
    language = payload.language if payload else "en"
    return assistant_service.create_session(_directory(project), language)


@router.patch(
    "/projects/{project_id}/assistant/sessions/{session_id}",
    response_model=AssistantSessionOut,
)
def rename_assistant_session(
    project: ProjectDep,
    session_id: str,
    payload: AssistantSessionPatch,
) -> dict[str, Any]:
    return assistant_service.rename_session(
        _directory(project), session_id, payload.title
    )


@router.delete(
    "/projects/{project_id}/assistant/sessions/{session_id}",
    status_code=status.HTTP_200_OK,
)
def delete_assistant_session(project: ProjectDep, session_id: str) -> dict[str, Any]:
    assistant_service.delete_session(_directory(project), session_id)
    return {"ok": True}


@router.get(
    "/projects/{project_id}/assistant/sessions/{session_id}/messages",
    response_model=AssistantMessagesOut,
)
def list_assistant_messages(
    project: ProjectDep, session_id: str
) -> dict[str, Any]:
    return {
        "messages": assistant_service.list_messages(_directory(project), session_id)
    }


@router.post(
    "/projects/{project_id}/assistant/attachments",
    response_model=AssistantAttachmentOut,
)
def upload_assistant_attachment(
    project: ProjectDep,
    session: DbSession,
    file: UploadFile = File(...),
) -> dict[str, Any]:
    data = file.file.read(assistant_service.MAX_ATTACHMENT_BYTES + 1)
    result = assistant_service.extract_attachment(file.filename or "attachment", data)
    touch_project(session, project)
    return {**result, "supported": True}


@router.get(
    "/projects/{project_id}/assistant/cache",
    response_model=AssistantCacheOut,
)
def read_assistant_cache(project: ProjectDep) -> dict[str, Any]:
    return assistant_service.cache_stats(_directory(project))


@router.delete(
    "/projects/{project_id}/assistant/cache",
    response_model=AssistantCacheClearOut,
)
def clear_assistant_cache(
    project: ProjectDep, session: DbSession
) -> dict[str, Any]:
    deleted = assistant_service.clear_cache(_directory(project))
    touch_project(session, project)
    return {"deleted": deleted}


@router.post(
    "/projects/{project_id}/assistant/sessions/{session_id}/messages",
    response_class=StreamingResponse,
)
def send_assistant_message(
    project: ProjectDep,
    session_id: str,
    payload: AssistantSendIn,
    session: DbSession,
) -> StreamingResponse:
    directory = _directory(project)
    attachments = _check_attachment_text(payload.attachments)
    connection_id, model_id = assistant_service.resolve_target(
        session, payload.connection_id, payload.model_id
    )
    model_key = assistant_service.model_key(connection_id, model_id)
    source_connection = (
        session.get(AiConnection, connection_id) if connection_id else None
    )
    # Never spend money on a hidden cache-matching request. Paid connections use
    # local matching only; the visible chat request keeps its own approval.
    paid_connection = bool(
        source_connection is not None and source_connection.cost_class == "paid"
    )
    prepared = assistant_service.prepare_send(
        directory,
        session_id,
        content=payload.content,
        language=payload.language,
        attachments=attachments,
        document_text=payload.document_text,
        regenerate=payload.regenerate,
        model_key=model_key,
        connection_id=connection_id,
        model_id=model_id,
        bypass_cache=payload.bypass_cache or payload.regenerate,
        allow_ai_match=payload.allow_ai_match and not paid_connection,
        app_session=session,
        confirm_paid=payload.confirm_paid,
    )
    touch_project(session, project)

    user_message = prepared["user_message"]
    entry = prepared["cache_entry"]
    project_id = project.id

    if entry is not None:
        assistant_service.record_cache_hit(directory, entry["id"])
        reply = assistant_service.persist_cached_reply(directory, session_id, entry)

        def cached_events():
            yield _sse(
                {
                    "type": "meta",
                    "cached": True,
                    "cache_id": entry["id"],
                    "cache_score": round(prepared["cache_score"] or 0.0, 3),
                    "cache_mode": prepared["cache_mode"],
                    "provider": entry.get("provider"),
                    "model": entry.get("model"),
                    "session_id": session_id,
                    "user_message": user_message,
                }
            )
            yield _sse({"type": "delta", "text": entry["response"]})
            yield _sse(
                {
                    "type": "done",
                    "cached": True,
                    "cache_id": entry["id"],
                    "session_id": session_id,
                    "message": reply,
                }
            )

        return StreamingResponse(
            cached_events(), media_type="text/event-stream", headers=_SSE_HEADERS
        )

    system_prompt = assistant_service.build_system_prompt(
        payload.language,
        payload.content,
        has_attachments=bool(attachments),
        has_document=bool(payload.document_text),
    )
    user_text = assistant_service.build_user_prompt(
        payload.content, attachments, payload.document_text
    )
    history = prepared["history"]

    def events():
        collected: list[str] = []
        session_factory = get_session_factory()
        try:
            with session_factory() as stream_session:
                for event in ai_router.stream_complete(
                    stream_session,
                    "assistant_chat",
                    system_prompt=system_prompt,
                    user_text=user_text,
                    history=history,
                    connection_id=connection_id,
                    model_id=model_id,
                    project_id=project_id,
                    confirm_paid=payload.confirm_paid,
                    temperature=0.3,
                ):
                    kind = event.get("type")
                    if kind == "delta":
                        collected.append(str(event.get("text") or ""))
                        yield _sse(event)
                    elif kind == "meta":
                        yield _sse(
                            {
                                **event,
                                "cached": False,
                                "cache_mode": prepared["cache_mode"],
                                "session_id": session_id,
                                "user_message": user_message,
                            }
                        )
                    elif kind == "done":
                        text = "".join(collected)
                        message = assistant_service.persist_reply(
                            directory,
                            session_id,
                            text,
                            provider=event.get("provider"),
                            model=event.get("model"),
                            question=payload.content,
                            language=prepared["cache_language"],
                            attachment_key=prepared["attachment_key"],
                            context_key=prepared["context_key"],
                            model_key=model_key,
                        )
                        yield _sse(
                            {
                                **event,
                                "type": "done",
                                "cached": False,
                                "session_id": session_id,
                                "message": message,
                            }
                        )
        except AppError as exc:
            yield _sse(
                {"type": "error", "code": exc.code, "message": exc.message}
            )
        except GeneratorExit:
            # The user stopped or navigated away. The user turn is kept, the
            # partial answer is discarded, and Retry reuses the same turn.
            raise
        except Exception:
            logger.exception("Assistant stream failed.")
            yield _sse(
                {
                    "type": "error",
                    "code": "assistant_failed",
                    "message": "The assistant could not finish this reply. Try again.",
                }
            )

    return StreamingResponse(
        events(), media_type="text/event-stream", headers=_SSE_HEADERS
    )
