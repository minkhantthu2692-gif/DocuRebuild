from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

ThemeMode = Literal["system", "light", "dark"]
AccentName = Literal["indigo", "violet", "blue", "teal", "emerald", "amber", "rose"]
RadiusStyle = Literal["compact", "soft", "rounded"]
# Glass blur intensity, 0 (off) to 10 (strongest).
LEGACY_BLUR_LEVELS = {"off": 0, "subtle": 6, "strong": 9}
MAX_BLUR_LEVEL = 10
Density = Literal["comfortable", "compact"]
FontSizePreset = Literal["sm", "md", "lg"]
MotionPreference = Literal["full", "reduced"]
LanguageCode = Literal["en", "my", "system"]
DocumentFont = Literal["serif", "sans"]
PdfPageSize = Literal["a4", "letter"]
PdfMargin = Literal["narrow", "normal", "wide"]


class AppearanceSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    theme: ThemeMode = "system"
    accent: AccentName = "indigo"
    radius: RadiusStyle = "soft"
    blur: int = Field(default=6, ge=0, le=MAX_BLUR_LEVEL)
    density: Density = "comfortable"
    font_size: FontSizePreset = "md"
    motion: MotionPreference = "full"
    full_view_on_open: bool = False

    @field_validator("blur", mode="before")
    @classmethod
    def _migrate_legacy_blur(cls, value: object) -> int:
        """Accept the 1.x off/subtle/strong names and clamp stored numbers.

        Settings saved by an older build must keep every other appearance
        preference, so a legacy blur name is converted instead of failing the
        whole snapshot validation.
        """
        if isinstance(value, str):
            return LEGACY_BLUR_LEVELS.get(value, 6)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return 6
        return max(0, min(MAX_BLUR_LEVEL, int(value)))


class AppearancePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    theme: ThemeMode | None = None
    accent: AccentName | None = None
    radius: RadiusStyle | None = None
    blur: int | None = Field(default=None, ge=0, le=MAX_BLUR_LEVEL)
    density: Density | None = None
    font_size: FontSizePreset | None = None
    motion: MotionPreference | None = None
    full_view_on_open: bool | None = None


class EditorSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    document_font: DocumentFont = "serif"


class EditorPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    document_font: DocumentFont | None = None


class ExportSettings(BaseModel):
    """Local document export preferences. Only PDF uses a layout choice."""

    model_config = ConfigDict(extra="forbid")

    pdf_page_size: PdfPageSize = "a4"
    pdf_margin: PdfMargin = "normal"


class ExportPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pdf_page_size: PdfPageSize | None = None
    pdf_margin: PdfMargin | None = None


class BackupSettings(BaseModel):
    """Local backup vault preferences. Automatic copies run only when opted in."""

    model_config = ConfigDict(extra="forbid")

    auto_on_open: bool = False
    # Minimum age of the newest copy before opening a project creates another.
    interval_hours: int = Field(default=24, ge=1, le=24 * 30)
    # Newest copies kept per project, for manual and automatic copies alike.
    keep_copies: int = Field(default=5, ge=1, le=50)


class BackupPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    auto_on_open: bool | None = None
    interval_hours: int | None = Field(default=None, ge=1, le=24 * 30)
    keep_copies: int | None = Field(default=None, ge=1, le=50)


class AppSettings(BaseModel):
    """Non-AI application preferences.

    AI connections, task routes, usage limits and privacy settings are managed
    by the BYOK service and its own endpoints, not in this JSON blob.
    """

    model_config = ConfigDict(extra="forbid")

    language: LanguageCode = "en"
    appearance: AppearanceSettings = Field(default_factory=AppearanceSettings)
    editor: EditorSettings = Field(default_factory=EditorSettings)
    export: ExportSettings = Field(default_factory=ExportSettings)
    backups: BackupSettings = Field(default_factory=BackupSettings)


class SettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: LanguageCode | None = None
    appearance: AppearancePatch | None = None
    editor: EditorPatch | None = None
    export: ExportPatch | None = None
    backups: BackupPatch | None = None
