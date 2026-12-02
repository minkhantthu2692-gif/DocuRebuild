import { describe, expect, it } from "vitest";

import {
  parseAssistantEvent,
  takeAssistantFrames,
} from "@/lib/assistant-stream";

describe("assistant SSE parsing", () => {
  it("parses a data frame and ignores non-data lines", () => {
    expect(parseAssistantEvent('data: {"type":"delta","text":"Hi"}')).toEqual({
      type: "delta",
      text: "Hi",
    });
    expect(parseAssistantEvent(": keep-alive")).toBeNull();
    expect(parseAssistantEvent("event: message")).toBeNull();
    expect(parseAssistantEvent("data: not-json")).toBeNull();
    expect(parseAssistantEvent('data: {"text":"missing type"}')).toBeNull();
  });

  it("keeps an incomplete frame and returns only complete events", () => {
    const first = takeAssistantFrames(
      'data: {"type":"meta","cached":false}\n\ndata: {"type":"delta","text":"Hel',
    );
    expect(first.events).toEqual([{ type: "meta", cached: false }]);
    expect(first.rest).toContain('"Hel');

    const second = takeAssistantFrames(`${first.rest}lo"}\n\n`);
    expect(second.events).toEqual([{ type: "delta", text: "Hello" }]);
    expect(second.rest).toBe("");
  });

  it("normalizes CRLF frames and drops a malformed frame without losing the rest", () => {
    const parsed = takeAssistantFrames(
      'data: {bad}\r\n\r\ndata: {"type":"done","cached":true}\r\n\r\n',
    );
    expect(parsed.events).toEqual([{ type: "done", cached: true }]);
  });
});
