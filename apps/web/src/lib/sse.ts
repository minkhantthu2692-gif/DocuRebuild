/**
 * Minimal server-sent-events reader shared by streaming AI endpoints.
 *
 * Only `data:` frames carry JSON. Comment lines and keep-alive blank lines are
 * ignored, and a malformed frame is dropped rather than breaking a reply that
 * is already streaming. Events are delivered as they arrive; nothing is
 * buffered beyond the current partial frame.
 */

export interface SseEvent {
  type: string;
}

/** Parse one SSE line, returning null for comments, blanks and bad JSON. */
export function parseSseEvent<T extends SseEvent>(line: string): T | null {
  const trimmed = line.trimEnd();
  if (!trimmed.startsWith("data:")) return null;
  const data = trimmed.slice("data:".length).trim();
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as T;
    if (!parsed || typeof parsed !== "object" || typeof parsed.type !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** Split complete SSE frames out of a growing text buffer. */
export function takeSseFrames<T extends SseEvent>(buffer: string): {
  events: T[];
  rest: string;
} {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const parts = normalized.split("\n\n");
  const rest = parts.pop() ?? "";
  const events: T[] = [];
  for (const frame of parts) {
    for (const line of frame.split("\n")) {
      const event = parseSseEvent<T>(line);
      if (event) events.push(event);
    }
  }
  return { events, rest };
}

/**
 * Read an SSE response until it closes, cancelling the reader when the caller's
 * AbortSignal fires.
 */
export async function readSseEvents<T extends SseEvent>(
  response: Response,
  onEvent: (event: T) => void,
  signal?: AbortSignal,
): Promise<void> {
  const body = response.body;
  if (!body) return;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      if (signal?.aborted) break;
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { events, rest } = takeSseFrames<T>(buffer);
      buffer = rest;
      for (const event of events) onEvent(event);
    }
    buffer += decoder.decode();
    const { events } = takeSseFrames<T>(`${buffer}\n\n`);
    for (const event of events) onEvent(event);
  } finally {
    if (signal?.aborted) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
}
