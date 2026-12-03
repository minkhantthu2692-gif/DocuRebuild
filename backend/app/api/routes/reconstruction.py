"""Project-scoped AI text reconstruction endpoints.

Reconstruction reuses the BYOK router and the ``reconstruction`` AI task, so
provider selection, keys, limits, paid confirmation and the usage ledger behave
exactly like every other AI feature. The local cache and history live in the
project database and are checked before any request is made.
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
from app.schemas.reconstruction import (
    ReconstructionCacheClearOut,
    ReconstructionCacheOut,
    ReconstructionHistoryClearOut,
    ReconstructionHistoryOut,
    ReconstructionRequest,
)
from app.services import ai_router, ai_store
from app.services import projects as project_service
from app.services import reconstruction as reconstruction_service
from app.services.projects import touch_project

logger = logging.getLogger(__name__)

router = APIRouter(tags=["reconstruction"])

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
    session: DbSession, payload: ReconstructionRequest
) -> tuple[str | None, str | None]:
    if bool(payload.connection_id) != bool(payload.model_id):
        raise AppError(
            422,
            "reconstruction_model_incomplete",
            "Choose both a connection and a model, or leave both empty to use "
            "the default route.",
        )
    if payload.connection_id and payload.model_id:
        return payload.connection_id, payload.model_id
    route = ai_store.effective_route(session, "reconstruction")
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
    "/projects/{project_id}/reconstruction/cache",
    response_model=ReconstructionCacheOut,
)
def read_reconstruction_cache(project: ProjectDep) -> dict[str, Any]:
    return reconstruction_service.cache_stats(_directory(project))


@router.delete(
    "/projects/{project_id}/reconstruction/cache",
    response_model=ReconstructionCacheClearOut,
)
def clear_reconstruction_cache(
    project: ProjectDep, session: DbSession
) -> dict[str, Any]:
    deleted = reconstruction_service.clear_cache(_directory(project))
    touch_project(session, project)
    return {"deleted": deleted}


@router.get(
    "/projects/{project_id}/reconstruction/history",
    response_model=ReconstructionHistoryOut,
)
def list_reconstruction_history(
    project: ProjectDep,
    query: str = Query(default="", max_length=200),
    limit: int = Query(default=reconstruction_service.HISTORY_LIMIT, ge=1, le=200),
) -> dict[str, Any]:
    return {
        "entries": reconstruction_service.list_history(
            _directory(project), query=query, limit=limit
        )
    }


@router.delete(
    "/projects/{project_id}/reconstruction/history",
    response_model=ReconstructionHistoryClearOut,
)
def clear_reconstruction_history(
    project: ProjectDep, session: DbSession
) -> dict[str, Any]:
    deleted = reconstruction_service.clear_history(_directory(project))
    touch_project(session, project)
    return {"deleted": deleted}


@router.delete(
    "/projects/{project_id}/reconstruction/history/{entry_id}",
    status_code=status.HTTP_200_OK,
)
def delete_reconstruction_history(
    project: ProjectDep, entry_id: str, session: DbSession
) -> dict[str, Any]:
    reconstruction_service.delete_history(_directory(project), entry_id)
    touch_project(session, project)
    return {"ok": True}


@router.post(
    "/projects/{project_id}/reconstruction/reconstruct",
    response_class=StreamingResponse,
)
def reconstruct(
    project: ProjectDep,
    payload: ReconstructionRequest,
    session: DbSession,
) -> StreamingResponse:
    directory = _directory(project)
    text, context = reconstruction_service.validate_request(
        text=payload.text,
        mode=payload.mode,
        instructions=payload.instructions,
        context=payload.context,
        character_limit=payload.character_limit,
        allow_chunking=payload.allow_chunking,
    )
    connection_id, model_id = _target(session, payload)
    provider, model = _model_names(session, connection_id, model_id)
    model_key = reconstruction_service.model_key(connection_id, model_id)

    source_evidence = None
    if payload.source_verification:
        if not payload.source_page_id:
            raise AppError(
                422,
                "reconstruction_source_required",
                "Open a source page before verifying against the original.",
            )
        ai_router.ensure_image_input(session, connection_id, model_id)
        source_evidence = reconstruction_service.build_source_evidence(
            directory,
            payload.source_page_id,
            text,
        )

    context_hash = reconstruction_service.source_context_fingerprint(
        context,
        source_evidence.fingerprint if source_evidence is not None else "",
    )
    chunks = reconstruction_service.split_chunks(text, payload.character_limit)

    hits: list[dict[str, Any] | None] = []
    modes: list[str] = []
    for chunk in chunks:
        entry, mode = reconstruction_service.find_cached(
            directory,
            source_text=chunk,
            mode=payload.mode,
            instructions=payload.instructions,
            context_hash=context_hash,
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

    confirm_paid = payload.confirm_paid
    touch_project(session, project)

    system_prompt = reconstruction_service.build_system_prompt(
        payload.mode,
        source_verification=source_evidence is not None,
    )
    project_id = project.id
    mode = payload.mode
    instructions = payload.instructions
    character_limit = payload.character_limit
    allow_similar = payload.allow_similar
    source_image = source_evidence.image_b64 if source_evidence is not None else None
    source_page_id = source_evidence.page_id if source_evidence is not None else None
    source_page_number = (
        source_evidence.page_number if source_evidence is not None else None
    )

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
                "mode": mode,
                "cached_chunks": cached_count,
                "chunks": len(chunks),
                "characters": len(text),
                "character_limit": character_limit,
                "context_characters": len(context),
                "provider": provider,
                "model": model,
                "source_verification": source_evidence is not None,
                "source_page_id": source_page_id,
                "source_page_number": source_page_number,
            }
        )

        session_factory = get_session_factory()
        try:
            with session_factory() as stream_session:
                for index, chunk in enumerate(chunks):
                    entry = hits[index]
                    if entry is not None:
                        reconstruction_service.record_cache_hit(
                            directory, entry["id"]
                        )
                        collected.append(entry["reconstructed_text"])
                        yield _sse(
                            {"type": "delta", "text": entry["reconstructed_text"]}
                        )
                        if index < len(chunks) - 1:
                            yield _sse({"type": "delta", "text": "\n\n"})
                            collected.append("\n\n")
                        continue

                    user_text = reconstruction_service.build_user_prompt(
                        text=chunk,
                        mode=mode,
                        instructions=instructions,
                        context=context,
                        source_verification=source_evidence is not None,
                    )
                    chunk_parts: list[str] = []
                    for event in ai_router.stream_complete(
                        stream_session,
                        "reconstruction",
                        system_prompt=system_prompt,
                        user_text=user_text,
                        image_b64=source_image,
                        connection_id=connection_id,
                        model_id=model_id,
                        project_id=project_id,
                        confirm_paid=confirm_paid,
                        temperature=0.1,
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

                    reconstructed = "".join(chunk_parts).strip()
                    if not reconstructed:
                        raise AppError(
                            502,
                            "reconstruction_empty_response",
                            "The configured AI provider returned no reconstructed text.",
                        )
                    reconstruction_service.store_cache(
                        directory,
                        source_text=chunk,
                        mode=mode,
                        instructions=instructions,
                        context_hash=context_hash,
                        model_key_value=model_key,
                        reconstructed_text=reconstructed,
                        provider=ai_provider,
                        model=ai_model,
                    )
                    collected.append(reconstructed)
                    # Chunks are reconstructed separately, so the visible result
                    # must join them the way the source was split.
                    if index < len(chunks) - 1:
                        yield _sse({"type": "delta", "text": "\n\n"})
                        collected.append("\n\n")

            reconstructed_text = "".join(collected).strip()
            if not reconstructed_text:
                raise AppError(
                    502,
                    "reconstruction_empty_response",
                    "The configured AI provider returned no reconstructed text.",
                )
            entry = reconstruction_service.add_history(
                directory,
                source_text=text,
                reconstructed_text=reconstructed_text,
                mode=mode,
                instructions=instructions,
                context_text=context,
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
            # already finished, but do not record a partial reconstruction.
            raise
        except Exception:
            logger.exception("Reconstruction stream failed.")
            yield _sse(
                {
                    "type": "error",
                    "code": "reconstruction_failed",
                    "message": "The reconstruction could not be completed. Try again.",
                }
            )

    return StreamingResponse(
        events(), media_type="text/event-stream", headers=_SSE_HEADERS
    )
