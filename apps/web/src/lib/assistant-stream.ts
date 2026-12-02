import type { AssistantStreamEvent } from "@docurebuild/shared-types";

import { parseSseEvent, readSseEvents, takeSseFrames } from "@/lib/sse";

/** Parse one SSE line from the assistant endpoint. */
export function parseAssistantEvent(line: string): AssistantStreamEvent | null {
  return parseSseEvent<AssistantStreamEvent>(line);
}

/** Split complete assistant SSE frames out of a growing text buffer. */
export function takeAssistantFrames(buffer: string): {
  events: AssistantStreamEvent[];
  rest: string;
} {
  return takeSseFrames<AssistantStreamEvent>(buffer);
}

/**
 * Read an assistant SSE response until it closes.
 *
 * The reader is cancelled when the caller's AbortSignal fires. Events are
 * delivered in order; the function does not buffer the whole reply.
 */
export function readAssistantEvents(
  response: Response,
  onEvent: (event: AssistantStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return readSseEvents<AssistantStreamEvent>(response, onEvent, signal);
}
