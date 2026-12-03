/** Maximum surrounding document text sent with one reconstruction request. */
export const MAX_CONTEXT_CHARACTERS = 3_000;

/**
 * Build a bounded window of document context around the selected passage.
 *
 * The window is trimmed, normalised to `\n` line endings and capped so the
 * prompt stays small. The selected text itself is removed when it can be found,
 * because the request already carries it separately. This is only supporting
 * material: the panel shows it nowhere and never writes it back.
 */
export function surroundingContext(
  documentText: string,
  anchor = "",
  limit = MAX_CONTEXT_CHARACTERS,
): string {
  const trimmedAnchor = anchor.trim();
  const clean = documentText.replace(/\r\n?/g, "\n").trim();
  if (!clean) return "";
  const target = Math.max(200, Math.round(limit));

  const index = trimmedAnchor ? clean.indexOf(trimmedAnchor) : -1;
  let slice: string;
  if (index >= 0) {
    const before = Math.floor(target / 2);
    const after = Math.max(0, target - before - trimmedAnchor.length);
    slice = clean.slice(
      Math.max(0, index - before),
      Math.min(clean.length, index + trimmedAnchor.length + after),
    );
    const removed = slice.indexOf(trimmedAnchor);
    if (removed >= 0) {
      slice =
        slice.slice(0, removed) + "\n" + slice.slice(removed + trimmedAnchor.length);
    }
  } else {
    slice = clean.slice(0, target);
  }
  return slice.trim().slice(0, target).trim();
}
