from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from app.services.translation_languages import LANGUAGES, SOURCE_LANGUAGES

TranslationSourceLanguage = Literal[*SOURCE_LANGUAGES]
TranslationLanguage = Literal[*LANGUAGES]
TranslationStyle = Literal["natural", "literal", "formal", "simple", "academic"]


class TranslationRequest(BaseModel):
    text: str = Field(default="", max_length=20_000)
    source_language: TranslationSourceLanguage = "auto"
    target_language: TranslationLanguage = "my"
    style: TranslationStyle = "natural"
    instructions: str = Field(default="", max_length=500)
    connection_id: str | None = Field(default=None, max_length=64)
    model_id: str | None = Field(default=None, max_length=200)
    bypass_cache: bool = False
    allow_similar: bool = True
    # Per-request size guard. Text over the limit is split into ordered parts
    # when chunking is enabled, and refused (never truncated) when it is not.
    character_limit: int = Field(default=1_000, ge=100, le=20_000)
    allow_chunking: bool = True
    confirm_paid: bool = False

    @field_validator("text", "instructions", "connection_id", "model_id")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value


class TranslationHistoryEntryOut(BaseModel):
    id: str
    source_text: str
    translated_text: str
    source_language: str
    detected_language: str
    target_language: str
    style: str
    instructions: str
    provider: str | None = None
    model: str | None = None
    cached: bool = False
    created_at: str


class TranslationHistoryOut(BaseModel):
    entries: list[TranslationHistoryEntryOut]


class TranslationCacheOut(BaseModel):
    entries: int
    limit: int
    ttl_days: int


class TranslationCacheClearOut(BaseModel):
    deleted: int


class TranslationHistoryClearOut(BaseModel):
    deleted: int


# SSE payloads are declared for the shared contract; the route serializes the
# same keys so the client can discriminate on ``type``.
class TranslationStreamMeta(BaseModel):
    type: Literal["meta"] = "meta"
    cached: bool = False
    cache_mode: Literal["exact", "normalized", "similar", "partial", "miss"]
    detected_language: str = ""
    source_language: str
    target_language: str
    provider: str | None = None
    model: str | None = None
    chunks: int = 1
    cached_chunks: int = 0
    characters: int = 0
    character_limit: int = 1_000


class TranslationStreamDone(BaseModel):
    type: Literal["done"] = "done"
    cached: bool = False
    cache_mode: str
    provider: str | None = None
    model: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    entry: TranslationHistoryEntryOut | None = None


class TranslationStreamError(BaseModel):
    type: Literal["error"] = "error"
    code: str
    message: str


def event_payload(model: BaseModel) -> dict[str, Any]:
    return model.model_dump()
