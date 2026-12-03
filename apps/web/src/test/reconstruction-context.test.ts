import { describe, expect, it } from "vitest";

import {
  MAX_CONTEXT_CHARACTERS,
  surroundingContext,
} from "@/lib/reconstruction-context";

describe("reconstruction surrounding context", () => {
  it("returns an empty string when there is no document text", () => {
    expect(surroundingContext("")).toBe("");
    expect(surroundingContext("   \n  ")).toBe("");
  });

  it("caps the window and normalises line endings", () => {
    const documentText = `${"one\r\n".repeat(2000)}tail`;
    const context = surroundingContext(documentText);
    expect(context.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARACTERS);
    expect(context).not.toContain("\r");
  });

  it("removes the selected passage and keeps text from both sides", () => {
    const documentText =
      "Before the passage. The selected sentence sits here. After the passage.";
    const context = surroundingContext(
      documentText,
      "The selected sentence sits here.",
      200,
    );
    expect(context).toContain("Before the passage.");
    expect(context).toContain("After the passage.");
    expect(context).not.toContain("The selected sentence sits here.");
  });

  it("falls back to the start when the anchor is not found", () => {
    const documentText = "Alpha beta gamma delta epsilon zeta eta theta.";
    const context = surroundingContext(documentText, "missing anchor", 40);
    expect(context).toBe(documentText);
  });

  it("always leaves a usable minimum window", () => {
    const documentText = "a".repeat(500);
    expect(surroundingContext(documentText, "", 10)).toHaveLength(200);
  });
});
