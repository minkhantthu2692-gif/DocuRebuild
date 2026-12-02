import { beforeEach, describe, expect, it } from "vitest";

import {
  ASSISTANT_MAX_WIDTH,
  ASSISTANT_MIN_WIDTH,
  clampAssistantWidth,
  readAssistantLayout,
  readAssistantModel,
  readAssistantSession,
  writeAssistantLayout,
  writeAssistantModel,
  writeAssistantSession,
} from "@/lib/assistant-layout";

describe("assistant layout persistence", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("clamps a remembered width to the safe range", () => {
    expect(clampAssistantWidth(10)).toBe(ASSISTANT_MIN_WIDTH);
    expect(clampAssistantWidth(9999)).toBe(ASSISTANT_MAX_WIDTH);
    expect(clampAssistantWidth(420)).toBe(420);
    expect(clampAssistantWidth(Number.NaN)).toBe(380);
  });

  it("round-trips width, open state, language and smart matching", () => {
    writeAssistantLayout({ open: true, width: 444, language: "my", smartMatch: false });
    expect(readAssistantLayout()).toEqual({
      open: true,
      width: 444,
      language: "my",
      smartMatch: false,
    });
  });

  it("keeps the selected model and the active chat per project", () => {
    writeAssistantModel("connection:model");
    expect(readAssistantModel()).toBe("connection:model");
    writeAssistantSession("project-a", "session-a");
    writeAssistantSession("project-b", "session-b");
    expect(readAssistantSession("project-a")).toBe("session-a");
    expect(readAssistantSession("project-b")).toBe("session-b");
    writeAssistantSession("project-a", null);
    expect(readAssistantSession("project-a")).toBeNull();
  });

  it("falls back to defaults for unreadable storage", () => {
    localStorage.setItem("docurebuild.assistant-layout", "not json");
    expect(readAssistantLayout().width).toBe(380);
    expect(readAssistantLayout().open).toBe(false);
  });
});
