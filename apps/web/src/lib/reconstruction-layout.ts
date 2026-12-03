import type { ReconstructionMode } from "@docurebuild/shared-types";

/**
 * Device-level text reconstruction preferences. Results, cache and history live
 * in the project database; only the floating panel geometry and the user's last
 * choices stay in the browser.
 */
export interface ReconstructionLayout {
  open: boolean;
  minimized: boolean;
  /** Null means "place automatically near the bottom-right of the workspace". */
  x: number | null;
  y: number | null;
  width: number;
  height: number;
  mode: ReconstructionMode;
  /** Send surrounding document text with the request when the editor has it. */
  contextEnabled: boolean;
  /** Compare the text with the open source page image during reconstruction. */
  verifySource: boolean;
  allowSimilar: boolean;
  /** Per-request size guard, in Unicode code points. */
  characterLimit: number;
  /** Split longer text into ordered parts instead of refusing it. */
  allowChunking: boolean;
}

export const RECONSTRUCTION_LAYOUT_KEY = "docurebuild.reconstruction-layout";

export const RECONSTRUCTION_MIN_WIDTH = 380;
export const RECONSTRUCTION_MIN_HEIGHT = 320;
export const RECONSTRUCTION_MAX_WIDTH = 820;
export const RECONSTRUCTION_MAX_HEIGHT = 920;
export const RECONSTRUCTION_VIEWPORT_MARGIN = 12;

export const DEFAULT_CHARACTER_LIMIT = 1_000;
export const MIN_CHARACTER_LIMIT = 100;
export const MAX_CHARACTER_LIMIT = 20_000;

export const RECONSTRUCTION_MODES: readonly ReconstructionMode[] = [
  "accurate",
  "grammar",
  "context",
];

export const DEFAULT_RECONSTRUCTION_LAYOUT: ReconstructionLayout = {
  open: false,
  minimized: false,
  x: null,
  y: null,
  width: 480,
  height: 580,
  mode: "accurate",
  contextEnabled: true,
  verifySource: false,
  allowSimilar: true,
  characterLimit: DEFAULT_CHARACTER_LIMIT,
  allowChunking: true,
};

export interface ReconstructionBounds {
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
  return clamp(Math.round(value), MIN_CHARACTER_LIMIT, MAX_CHARACTER_LIMIT);
}

export function clampReconstructionSize(
  width: number,
  height: number,
): { width: number; height: number } {
  return {
    width: Number.isFinite(width)
      ? clamp(Math.round(width), RECONSTRUCTION_MIN_WIDTH, RECONSTRUCTION_MAX_WIDTH)
      : DEFAULT_RECONSTRUCTION_LAYOUT.width,
    height: Number.isFinite(height)
      ? clamp(
          Math.round(height),
          RECONSTRUCTION_MIN_HEIGHT,
          RECONSTRUCTION_MAX_HEIGHT,
        )
      : DEFAULT_RECONSTRUCTION_LAYOUT.height,
  };
}

/** Keep the whole panel inside the viewport, shrinking it only when needed. */
export function clampReconstructionBounds(
  bounds: ReconstructionBounds,
  viewport: { width: number; height: number },
): ReconstructionBounds {
  const maxWidth = Math.max(
    240,
    viewport.width - RECONSTRUCTION_VIEWPORT_MARGIN * 2,
  );
  const maxHeight = Math.max(
    200,
    viewport.height - RECONSTRUCTION_VIEWPORT_MARGIN * 2,
  );
  const width = Math.min(bounds.width, maxWidth, RECONSTRUCTION_MAX_WIDTH);
  const height = Math.min(bounds.height, maxHeight, RECONSTRUCTION_MAX_HEIGHT);
  return {
    width,
    height,
    x: clamp(
      bounds.x,
      RECONSTRUCTION_VIEWPORT_MARGIN,
      Math.max(
        RECONSTRUCTION_VIEWPORT_MARGIN,
        viewport.width - width - RECONSTRUCTION_VIEWPORT_MARGIN,
      ),
    ),
    y: clamp(
      bounds.y,
      RECONSTRUCTION_VIEWPORT_MARGIN,
      Math.max(
        RECONSTRUCTION_VIEWPORT_MARGIN,
        viewport.height - height - RECONSTRUCTION_VIEWPORT_MARGIN,
      ),
    ),
  };
}

/** Resolve the stored geometry, or a sensible bottom-right default. */
export function resolveReconstructionBounds(
  layout: ReconstructionLayout,
  viewport: { width: number; height: number },
): ReconstructionBounds {
  const size = clampReconstructionSize(layout.width, layout.height);
  const fallbackX =
    viewport.width - size.width - RECONSTRUCTION_VIEWPORT_MARGIN * 3;
  const fallbackY =
    viewport.height - size.height - RECONSTRUCTION_VIEWPORT_MARGIN * 6;
  return clampReconstructionBounds(
    {
      x: layout.x ?? fallbackX,
      y: layout.y ?? fallbackY,
      ...size,
    },
    viewport,
  );
}

export function readReconstructionLayout(): ReconstructionLayout {
  try {
    const raw = localStorage.getItem(RECONSTRUCTION_LAYOUT_KEY);
    if (!raw) return DEFAULT_RECONSTRUCTION_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<ReconstructionLayout>;
    const size = clampReconstructionSize(
      parsed.width ?? DEFAULT_RECONSTRUCTION_LAYOUT.width,
      parsed.height ?? DEFAULT_RECONSTRUCTION_LAYOUT.height,
    );
    return {
      open: Boolean(parsed.open),
      minimized: Boolean(parsed.minimized),
      x: typeof parsed.x === "number" && Number.isFinite(parsed.x) ? parsed.x : null,
      y: typeof parsed.y === "number" && Number.isFinite(parsed.y) ? parsed.y : null,
      ...size,
      mode: RECONSTRUCTION_MODES.includes(parsed.mode as ReconstructionMode)
        ? (parsed.mode as ReconstructionMode)
        : DEFAULT_RECONSTRUCTION_LAYOUT.mode,
      contextEnabled:
        parsed.contextEnabled ?? DEFAULT_RECONSTRUCTION_LAYOUT.contextEnabled,
      verifySource:
        parsed.verifySource ?? DEFAULT_RECONSTRUCTION_LAYOUT.verifySource,
      allowSimilar:
        parsed.allowSimilar ?? DEFAULT_RECONSTRUCTION_LAYOUT.allowSimilar,
      characterLimit: clampCharacterLimit(
        typeof parsed.characterLimit === "number"
          ? parsed.characterLimit
          : DEFAULT_CHARACTER_LIMIT,
      ),
      allowChunking:
        parsed.allowChunking ?? DEFAULT_RECONSTRUCTION_LAYOUT.allowChunking,
    };
  } catch {
    return DEFAULT_RECONSTRUCTION_LAYOUT;
  }
}

export function writeReconstructionLayout(layout: ReconstructionLayout): void {
  try {
    const size = clampReconstructionSize(layout.width, layout.height);
    localStorage.setItem(
      RECONSTRUCTION_LAYOUT_KEY,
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
