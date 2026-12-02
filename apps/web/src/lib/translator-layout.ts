import {
  TRANSLATION_LANGUAGE_CODES,
  type TranslationLanguage,
  type TranslationSourceLanguage,
  type TranslationStyle,
} from "@docurebuild/shared-types";

/**
 * Device-level translator preferences. Translations, cache and history live in
 * the project database; only the floating panel geometry and the user's last
 * language/style choices stay in the browser.
 */
export interface TranslatorLayout {
  open: boolean;
  minimized: boolean;
  /** Null means "place automatically near the bottom-right of the workspace". */
  x: number | null;
  y: number | null;
  width: number;
  height: number;
  sourceLanguage: TranslationSourceLanguage;
  targetLanguage: TranslationLanguage;
  /** Most recently chosen concrete languages, newest first. */
  recentLanguages: TranslationLanguage[];
  style: TranslationStyle;
  allowSimilar: boolean;
  /** Per-request size guard, in Unicode code points. */
  characterLimit: number;
  /** Split longer text into ordered parts instead of refusing it. */
  allowChunking: boolean;
}

export const TRANSLATOR_LAYOUT_KEY = "docurebuild.translator-layout";

export const TRANSLATOR_MIN_WIDTH = 340;
export const TRANSLATOR_MIN_HEIGHT = 300;
export const TRANSLATOR_MAX_WIDTH = 760;
export const TRANSLATOR_MAX_HEIGHT = 900;
export const TRANSLATOR_VIEWPORT_MARGIN = 12;

export const DEFAULT_CHARACTER_LIMIT = 1_000;
export const MIN_CHARACTER_LIMIT = 100;
export const MAX_CHARACTER_LIMIT = 20_000;

export const DEFAULT_TRANSLATOR_LAYOUT: TranslatorLayout = {
  open: false,
  minimized: false,
  x: null,
  y: null,
  width: 420,
  height: 540,
  sourceLanguage: "auto",
  targetLanguage: "my",
  recentLanguages: [],
  style: "natural",
  allowSimilar: true,
  characterLimit: DEFAULT_CHARACTER_LIMIT,
  allowChunking: true,
};

const SOURCE_LANGUAGES: readonly TranslationSourceLanguage[] = [
  "auto",
  ...TRANSLATION_LANGUAGE_CODES,
];
const TARGET_LANGUAGES = new Set<TranslationLanguage>(
  TRANSLATION_LANGUAGE_CODES,
);
const STYLES: readonly TranslationStyle[] = [
  "natural",
  "literal",
  "formal",
  "simple",
  "academic",
];

export interface TranslatorBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampCharacterLimit(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CHARACTER_LIMIT;
  return clamp(
    Math.round(value),
    MIN_CHARACTER_LIMIT,
    MAX_CHARACTER_LIMIT,
  );
}

export function clampTranslatorSize(width: number, height: number): {
  width: number;
  height: number;
} {
  return {
    width: Number.isFinite(width)
      ? clamp(Math.round(width), TRANSLATOR_MIN_WIDTH, TRANSLATOR_MAX_WIDTH)
      : DEFAULT_TRANSLATOR_LAYOUT.width,
    height: Number.isFinite(height)
      ? clamp(Math.round(height), TRANSLATOR_MIN_HEIGHT, TRANSLATOR_MAX_HEIGHT)
      : DEFAULT_TRANSLATOR_LAYOUT.height,
  };
}

/** Keep the whole panel inside the viewport, shrinking it only when needed. */
export function clampTranslatorBounds(
  bounds: TranslatorBounds,
  viewport: { width: number; height: number },
): TranslatorBounds {
  const maxWidth = Math.max(
    240,
    viewport.width - TRANSLATOR_VIEWPORT_MARGIN * 2,
  );
  const maxHeight = Math.max(
    200,
    viewport.height - TRANSLATOR_VIEWPORT_MARGIN * 2,
  );
  const width = Math.min(bounds.width, maxWidth, TRANSLATOR_MAX_WIDTH);
  const height = Math.min(bounds.height, maxHeight, TRANSLATOR_MAX_HEIGHT);
  return {
    width,
    height,
    x: clamp(
      bounds.x,
      TRANSLATOR_VIEWPORT_MARGIN,
      Math.max(
        TRANSLATOR_VIEWPORT_MARGIN,
        viewport.width - width - TRANSLATOR_VIEWPORT_MARGIN,
      ),
    ),
    y: clamp(
      bounds.y,
      TRANSLATOR_VIEWPORT_MARGIN,
      Math.max(
        TRANSLATOR_VIEWPORT_MARGIN,
        viewport.height - height - TRANSLATOR_VIEWPORT_MARGIN,
      ),
    ),
  };
}

/** Resolve the stored geometry, or a sensible bottom-right default. */
export function resolveTranslatorBounds(
  layout: TranslatorLayout,
  viewport: { width: number; height: number },
): TranslatorBounds {
  const size = clampTranslatorSize(layout.width, layout.height);
  const fallbackX =
    viewport.width - size.width - TRANSLATOR_VIEWPORT_MARGIN * 3;
  const fallbackY =
    viewport.height - size.height - TRANSLATOR_VIEWPORT_MARGIN * 6;
  return clampTranslatorBounds(
    {
      x: layout.x ?? fallbackX,
      y: layout.y ?? fallbackY,
      ...size,
    },
    viewport,
  );
}

export function readTranslatorLayout(): TranslatorLayout {
  try {
    const raw = localStorage.getItem(TRANSLATOR_LAYOUT_KEY);
    if (!raw) return DEFAULT_TRANSLATOR_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<TranslatorLayout>;
    const size = clampTranslatorSize(
      parsed.width ?? DEFAULT_TRANSLATOR_LAYOUT.width,
      parsed.height ?? DEFAULT_TRANSLATOR_LAYOUT.height,
    );
    return {
      open: Boolean(parsed.open),
      minimized: Boolean(parsed.minimized),
      x: typeof parsed.x === "number" && Number.isFinite(parsed.x) ? parsed.x : null,
      y: typeof parsed.y === "number" && Number.isFinite(parsed.y) ? parsed.y : null,
      ...size,
      sourceLanguage: SOURCE_LANGUAGES.includes(
        parsed.sourceLanguage as TranslationSourceLanguage,
      )
        ? (parsed.sourceLanguage as TranslationSourceLanguage)
        : DEFAULT_TRANSLATOR_LAYOUT.sourceLanguage,
      targetLanguage: TARGET_LANGUAGES.has(
        parsed.targetLanguage as TranslationLanguage,
      )
        ? (parsed.targetLanguage as TranslationLanguage)
        : DEFAULT_TRANSLATOR_LAYOUT.targetLanguage,
      recentLanguages: Array.isArray(parsed.recentLanguages)
        ? Array.from(
            new Set(
              parsed.recentLanguages.filter(
                (language): language is TranslationLanguage =>
                  typeof language === "string" &&
                  TARGET_LANGUAGES.has(language as TranslationLanguage),
              ),
            ),
          ).slice(0, 6)
        : DEFAULT_TRANSLATOR_LAYOUT.recentLanguages,
      style: STYLES.includes(parsed.style as TranslationStyle)
        ? (parsed.style as TranslationStyle)
        : DEFAULT_TRANSLATOR_LAYOUT.style,
      allowSimilar: parsed.allowSimilar ?? DEFAULT_TRANSLATOR_LAYOUT.allowSimilar,
      characterLimit: clampCharacterLimit(
        typeof parsed.characterLimit === "number"
          ? parsed.characterLimit
          : DEFAULT_CHARACTER_LIMIT,
      ),
      allowChunking:
        parsed.allowChunking ?? DEFAULT_TRANSLATOR_LAYOUT.allowChunking,
    };
  } catch {
    return DEFAULT_TRANSLATOR_LAYOUT;
  }
}

export function writeTranslatorLayout(layout: TranslatorLayout): void {
  try {
    const size = clampTranslatorSize(layout.width, layout.height);
    localStorage.setItem(
      TRANSLATOR_LAYOUT_KEY,
      JSON.stringify({
        ...layout,
        ...size,
        characterLimit: clampCharacterLimit(layout.characterLimit),
      }),
    );
  } catch {
    /* Storage may be unavailable; the in-memory layout still works. */
  }
}

/** The other supported language, used by the swap control. */
export function swappedLanguages(
  source: TranslationSourceLanguage,
  target: TranslationLanguage,
): { source: TranslationSourceLanguage; target: TranslationLanguage } {
  if (source === "auto") {
    // With Auto Detect there is no concrete source to swap, so the target
    // becomes the source and the other language becomes the target.
    return { source: target, target: target === "en" ? "my" : "en" };
  }
  // Both languages are concrete here, so the old source becomes the target.
  return { source: target, target: source };
}
