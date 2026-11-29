from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

AssistantLanguage = Literal["en", "my"]


class AssistantAttachmentIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    size: int = Field(ge=0)
    # Extracted text is produced by the local attachment endpoint, never uploaded
    # as an opaque blob with the chat request.
    text: str = Field(default="", max_length=60_000)


class AssistantSendIn(BaseModel):
    content: str = Field(default="", max_length=20_000)
    language: AssistantLanguage = "en"
    connection_id: str | None = Field(default=None, max_length=64)
    model_id: str | None = Field(default=None, max_length=200)
    attachments: list[AssistantAttachmentIn] = Field(default_factory=list, max_length=5)
    document_text: str | None = Field(default=None, max_length=120_000)
    bypass_cache: bool = False
    regenerate: bool = False
    allow_ai_match: bool = True
    confirm_paid: bool = False

    @field_validator("content", "document_text", "model_id", "connection_id")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value


class AssistantSessionCreate(BaseModel):
    language: AssistantLanguage = "en"


class AssistantSessionPatch(BaseModel):
    title: str = Field(min_length=1, max_length=120)


class AssistantSessionOut(BaseModel):
    id: str
    title: str
    language: str
    connection_id: str
    model_id: str
    created_at: str
    updated_at: str
    message_count: int = 0
    preview: str = ""


class AssistantSessionsOut(BaseModel):
    sessions: list[AssistantSessionOut]


class AssistantMessageOut(BaseModel):
    id: str
    session_id: str
    role: str
    content: str
    provider: str | None = None
    model: str | None = None
    cached: bool = False
    cache_id: str | None = None
    attachments: list[dict[str, Any]] = Field(default_factory=list)
    created_at: str


class AssistantMessagesOut(BaseModel):
    messages: list[AssistantMessageOut]


class AssistantAttachmentOut(BaseModel):
    name: str
    size: int
    text: str
    truncated: bool
    supported: bool = True


class AssistantCacheOut(BaseModel):
    entries: int
    limit: int
    ttl_days: int
    similarity_threshold: float


class AssistantCacheClearOut(BaseModel):
    deleted: int
