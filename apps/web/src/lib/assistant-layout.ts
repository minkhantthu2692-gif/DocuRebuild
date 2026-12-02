import type { AssistantLanguage } from "@docurebuild/shared-types";

/**
 * Device-level assistant preferences. The conversation itself lives in the
 * project database; only layout and the language preference stay in the browser.
 */
export interface AssistantLayout {
  open: boolean;
  width: number;
  language: AssistantLanguage | null;
  smartMatch: boolean;
}

export const ASSISTANT_LAYOUT_KEY = "docurebuild.assistant-layout";
export const ASSISTANT_MODEL_KEY = "docurebuild.assistant-model";
export const ASSISTANT_SESSION_KEY = "docurebuild.assistant-session";

export const ASSISTANT_MIN_WIDTH = 320;
export const ASSISTANT_MAX_WIDTH = 680;
export const DEFAULT_ASSISTANT_LAYOUT: AssistantLayout = {
  open: false,
  width: 380,
  language: null,
  smartMatch: true,
};

export function clampAssistantWidth(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_ASSISTANT_LAYOUT.width;
  return Math.min(ASSISTANT_MAX_WIDTH, Math.max(ASSISTANT_MIN_WIDTH, Math.round(value)));
}

export function readAssistantLayout(): AssistantLayout {
  try {
    const raw = localStorage.getItem(ASSISTANT_LAYOUT_KEY);
    if (!raw) return DEFAULT_ASSISTANT_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<AssistantLayout>;
    return {
      open: Boolean(parsed.open),
      width: clampAssistantWidth(parsed.width ?? DEFAULT_ASSISTANT_LAYOUT.width),
      language: parsed.language === "en" || parsed.language === "my" ? parsed.language : null,
      smartMatch: parsed.smartMatch ?? true,
    };
  } catch {
    return DEFAULT_ASSISTANT_LAYOUT;
  }
}

export function writeAssistantLayout(layout: AssistantLayout): void {
  try {
    localStorage.setItem(
      ASSISTANT_LAYOUT_KEY,
      JSON.stringify({ ...layout, width: clampAssistantWidth(layout.width) }),
    );
  } catch {
    /* Storage may be unavailable; the in-memory layout still works. */
  }
}

export function readAssistantModel(): string | null {
  try {
    return localStorage.getItem(ASSISTANT_MODEL_KEY);
  } catch {
    return null;
  }
}

export function writeAssistantModel(value: string | null): void {
  try {
    if (value) localStorage.setItem(ASSISTANT_MODEL_KEY, value);
    else localStorage.removeItem(ASSISTANT_MODEL_KEY);
  } catch {
    /* Storage may be unavailable. */
  }
}

export function readAssistantSession(projectId: string): string | null {
  try {
    return localStorage.getItem(`${ASSISTANT_SESSION_KEY}.${projectId}`);
  } catch {
    return null;
  }
}

export function writeAssistantSession(projectId: string, sessionId: string | null): void {
  try {
    const key = `${ASSISTANT_SESSION_KEY}.${projectId}`;
    if (sessionId) localStorage.setItem(key, sessionId);
    else localStorage.removeItem(key);
  } catch {
    /* Storage may be unavailable. */
  }
}
