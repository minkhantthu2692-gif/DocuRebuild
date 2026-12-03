from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

ReconstructionMode = Literal["accurate", "grammar", "context"]
ReconstructionCacheMode = Literal[
    "exact", "normalized", "similar", "partial", "miss"
]


class ReconstructionRequest(BaseModel):
    text: str = Field(default="", max_length=20_000)
    mode: ReconstructionMode = "accurate"
    instructions: str = Field(default="", max_length=500)
    # Surrounding document context used to resolve ambiguous passages. It is
    # validated, never silently truncated.
    context: str = Field(default="", max_length=8_000)
    connection_id: str | None = Field(default=None, max_length=64)
    model_id: str | None = Field(default=None, max_length=200)
    bypass_cache: bool = False
    allow_similar: bool = True
    character_limit: int = Field(default=1_000, ge=100, le=20_000)
    allow_chunking: bool = True
    confirm_paid: bool = False
    source_verification: bool = False
    source_page_id: str | None = Field(default=None, max_length=64)

    @field_validator(
        "text",
        "instructions",
        "context",
        "connection_id",
        "model_id",
        "source_page_id",
    )
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value


class ReconstructionHistoryEntryOut(BaseModel):
    id: str
    source_text: str
    reconstructed_text: str
    mode: str
    instructions: str
    context_text: str = ""
    provider: str | None = None
    model: str | None = None
    cached: bool = False
    created_at: str


class ReconstructionHistoryOut(BaseModel):
    entries: list[ReconstructionHistoryEntryOut]


class ReconstructionCacheOut(BaseModel):
    entries: int
    limit: int
    ttl_days: int


class ReconstructionCacheClearOut(BaseModel):
    deleted: int


class ReconstructionHistoryClearOut(BaseModel):
    deleted: int


class ReconstructionStreamMeta(BaseModel):
    type: Literal["meta"] = "meta"
    cached: bool = False
    cache_mode: ReconstructionCacheMode
    mode: str
    provider: str | None = None
    model: str | None = None
    chunks: int = 1
    cached_chunks: int = 0
    characters: int = 0
    character_limit: int = 1_000
    context_characters: int = 0
    source_verification: bool = False
    source_page_id: str | None = None
    source_page_number: int | None = None


class ReconstructionStreamDone(BaseModel):
    type: Literal["done"] = "done"
    cached: bool = False
    cache_mode: str
    provider: str | None = None
    model: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    entry: ReconstructionHistoryEntryOut | None = None


class ReconstructionStreamError(BaseModel):
    type: Literal["error"] = "error"
    code: str
    message: str


def event_payload(model: BaseModel) -> dict[str, Any]:
    return model.model_dump()
