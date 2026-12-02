"""Project-scoped translator endpoints.

Translation reuses the BYOK router and the ``translation`` AI task, so provider
selection, keys, limits, paid confirmation and the usage ledger behave exactly
like every other AI feature. The local cache and history live in the project
database and are checked before any request is made.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from fastapi import APIRouter, Query, status
from fastapi.responses import StreamingResponse

from app.api.deps import DbSession, ProjectDep
from app.core.errors import AppError
from app.db.models import AiConnection
from app.db.session import get_session_factory
from app.schemas.translator import (
    TranslationCacheClearOut,
    TranslationCacheOut,
    TranslationHistoryClearOut,
    TranslationHistoryOut,
    TranslationRequest,
)
from app.services import ai_router, ai_store
from app.services import projects as project_service
from app.services import translator as translator_service
from app.services.projects import touch_project

logger = logging.getLogger(__name__)

router = APIRouter(tags=["translator"])

_SSE_HEADERS = {
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
    "Connection": "keep-alive",
}


def _sse(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _directory(project) -> Any:
    return project_service.ensure_project_storage(project)


def _target(
    session: DbSession, payload: TranslationRequest
) -> tuple[str | None, str | None]:
    if bool(payload.connection_id) != bool(payload.model_id):
        raise AppError(
            422,
            "translation_model_incomplete",
            "Choose both a connection and a model, or leave both empty to use "
            "the default route.",
        )
    if payload.connection_id and payload.model_id:
        return payload.connection_id, payload.model_id
    route = ai_store.effective_route(session, "translation")
    if route is None:
        return None, None
    return route.connection_id, route.model_id


def _model_names(
    session: DbSession, connection_id: str | None, model_id: str | None
) -> tuple[str | None, str | None]:
    if not connection_id:
        return None, model_id
    connection = session.get(AiConnection, connection_id)
    return (connection.provider if connection else None), model_id


@router.get(
    "/projects/{project_id}/translator/cache",
    response_model=TranslationCacheOut,
)
def read_translation_cache(project: ProjectDep) -> dict[str, Any]:
    return translator_service.cache_stats(_directory(project))


@router.delete(
    "/projects/{project_id}/translator/cache",
    response_model=TranslationCacheClearOut,
)
def clear_translation_cache(
    project: ProjectDep, session: DbSession
) -> dict[str, Any]:
    deleted = translator_service.clear_cache(_directory(project))
    touch_project(session, project)
    return {"deleted": deleted}


@router.get(
    "/projects/{project_id}/translator/history",
    response_model=TranslationHistoryOut,
)
def list_translation_history(
    project: ProjectDep,
    query: str = Query(default="", max_length=200),
    limit: int = Query(default=translator_service.HISTORY_LIMIT, ge=1, le=200),
) -> dict[str, Any]:
    return {
        "entries": translator_service.list_history(
            _directory(project), query=query, limit=limit
        )
    }


@router.delete(
    "/projects/{project_id}/translator/history",
    response_model=TranslationHistoryClearOut,
)
def clear_translation_history(
    project: ProjectDep, session: DbSession
) -> dict[str, Any]:
    deleted = translator_service.clear_history(_directory(project))
    touch_project(session, project)
    return {"deleted": deleted}


@router.delete(
    "/projects/{project_id}/translator/history/{entry_id}",
    status_code=status.HTTP_200_OK,
)
def delete_translation_history(
    project: ProjectDep, entry_id: str, session: DbSession
) -> dict[str, Any]:
    translator_service.delete_history(_directory(project), entry_id)
    touch_project(session, project)
    return {"ok": True}


@router.post(
    "/projects/{project_id}/translator/translate",
    response_class=StreamingResponse,
)
def translate(
    project: ProjectDep,
    payload: TranslationRequest,
    session: DbSession,
) -> StreamingResponse:
    directory = _directory(project)
    text = translator_service.validate_request(
        text=payload.text,
        source_language=payload.source_language,
        target_language=payload.target_language,
        style=payload.style,
        instructions=payload.instructions,
        character_limit=payload.character_limit,
        allow_chunking=payload.allow_chunking,
    )
    connection_id, model_id = _target(session, payload)
    provider, model = _model_names(session, connection_id, model_id)
    model_key = translator_service.model_key(connection_id, model_id)

    detected = translator_service.detect_language(text)
    # Cache identity uses the resolved language so an auto-detected English
    # source shares entries with an explicit English selection.
    identity_language = detected or payload.source_language
    chunks = translator_service.split_chunks(text, payload.character_limit)

    hits: list[dict[str, Any] | None] = []
    modes: list[str] = []
    for chunk in chunks:
        entry, mode = translator_service.find_cached(
            directory,
            source_text=chunk,
            source_language=identity_language,
            target_language=payload.target_language,
            style=payload.style,
            instructions=payload.instructions,
            model_key_value=model_key,
            allow_similar=payload.allow_similar and not payload.bypass_cache,
        )
        if payload.bypass_cache:
            entry, mode = None, "miss"
        hits.append(entry)
        modes.append(mode)

    cached_count = sum(1 for entry in hits if entry is not None)
    if cached_count == len(chunks):
        overall = next((mode for mode in modes if mode != "miss"), "exact")
    elif cached_count > 0:
        overall = "partial"
    else:
        overall = "miss"

    # A cache lookup is local and free; only the AI request itself is subject to
    # the paid-connection approval the user gives in the panel.
    confirm_paid = payload.confirm_paid
    touch_project(session, project)

    system_prompt = translator_service.build_system_prompt(payload.style)
    configured_source = payload.source_language
    project_id = project.id

    def events():
        collected: list[str] = []
        input_tokens = 0
        output_tokens = 0
        ai_provider: str | None = provider if cached_count == len(chunks) else None
        ai_model: str | None = model if cached_count == len(chunks) else None
        yield _sse(
            {
                "type": "meta",
                "cached": cached_count == len(chunks),
                "cache_mode": overall,
                "cached_chunks": cached_count,
                "chunks": len(chunks),
                "characters": len(text),
                "character_limit": payload.character_limit,
                "detected_language": detected,
                "source_language": configured_source,
                "target_language": payload.target_language,
                "provider": provider,
                "model": model,
            }
        )

        session_factory = get_session_factory()
        try:
            with session_factory() as stream_session:
                for index, chunk in enumerate(chunks):
                    entry = hits[index]
                    if entry is not None:
                        translator_service.record_cache_hit(directory, entry["id"])
                        collected.append(entry["translated_text"])
                        yield _sse(
                            {"type": "delta", "text": entry["translated_text"]}
                        )
                        continue

                    user_text = translator_service.build_user_prompt(
                        text=chunk,
                        source_language=payload.source_language,
                        target_language=payload.target_language,
                        style=payload.style,
                        instructions=payload.instructions,
                    )
                    chunk_parts: list[str] = []
                    for event in ai_router.stream_complete(
                        stream_session,
                        "translation",
                        system_prompt=system_prompt,
                        user_text=user_text,
                        connection_id=connection_id,
                        model_id=model_id,
                        project_id=project_id,
                        confirm_paid=confirm_paid,
                        temperature=0.2,
                    ):
                        kind = event.get("type")
                        if kind == "delta":
                            chunk_parts.append(str(event.get("text") or ""))
                            yield _sse(event)
                        elif kind == "meta":
                            ai_provider = event.get("provider") or ai_provider
                            ai_model = event.get("model") or ai_model
                        elif kind == "done":
                            ai_provider = event.get("provider") or ai_provider
                            ai_model = event.get("model") or ai_model
                            input_tokens += int(event.get("input_tokens") or 0)
                            output_tokens += int(event.get("output_tokens") or 0)

                    translated = "".join(chunk_parts).strip()
                    if not translated:
                        raise AppError(
                            502,
                            "translation_empty_response",
                            "The configured AI provider returned no translation.",
                        )
                    translator_service.store_cache(
                        directory,
                        source_text=chunk,
                        source_language=identity_language,
                        target_language=payload.target_language,
                        style=payload.style,
                        instructions=payload.instructions,
                        model_key_value=model_key,
                        translated_text=translated,
                        provider=ai_provider,
                        model=ai_model,
                    )
                    collected.append(translated)
                    # Chunks are translated separately, so the visible result
                    # must join them the way the source was split.
                    if index < len(chunks) - 1:
                        yield _sse({"type": "delta", "text": "\n\n"})
                        collected.append("\n\n")

            translated_text = "".join(collected).strip()
            if not translated_text:
                raise AppError(
                    502,
                    "translation_empty_response",
                    "The configured AI provider returned no translation.",
                )
            entry = translator_service.add_history(
                directory,
                source_text=text,
                translated_text=translated_text,
                source_language=payload.source_language,
                detected_language=detected,
                target_language=payload.target_language,
                style=payload.style,
                instructions=payload.instructions,
                provider=ai_provider,
                model=ai_model,
                cached=cached_count == len(chunks),
            )
            yield _sse(
                {
                    "type": "done",
                    "cached": cached_count == len(chunks),
                    "cache_mode": overall,
                    "provider": ai_provider,
                    "model": ai_model,
                    "input_tokens": input_tokens or None,
                    "output_tokens": output_tokens or None,
                    "entry": entry,
                }
            )
        except AppError as exc:
            yield _sse({"type": "error", "code": exc.code, "message": exc.message})
        except GeneratorExit:
            # The user stopped or closed the panel: keep the cache entries that
            # already finished, but do not record a partial translation.
            raise
        except Exception:
            logger.exception("Translation stream failed.")
            yield _sse(
                {
                    "type": "error",
                    "code": "translation_failed",
                    "message": "The translation could not be completed. Try again.",
                }
            )

    return StreamingResponse(
        events(), media_type="text/event-stream", headers=_SSE_HEADERS
    )
