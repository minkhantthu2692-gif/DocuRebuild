import { DOMSerializer } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/react";

export interface ClipboardPayload {
  text: string;
  html: string;
}

export type ClipboardReadResult =
  | { status: "ok"; text: string; html: string }
  | { status: "empty" }
  | { status: "unavailable" };

function hasClipboard(): boolean {
  return typeof navigator !== "undefined" && Boolean(navigator.clipboard);
}

async function pasteWithDesktopBridge(): Promise<boolean | null> {
  const bridge = typeof window !== "undefined" ? window.docurebuild : undefined;
  if (typeof bridge?.paste !== "function") return null;
  try {
    return (await bridge.paste()) === true;
  } catch {
    return false;
  }
}

/**
 * Serialize the current selection once so copy and cut write the same rich
 * content. Formatting marks become HTML while text stays readable in plain
 * text targets.
 */
export function getSelectionPayload(editor: Editor): ClipboardPayload | null {
  const { from, to } = editor.state.selection;
  if (from === to) return null;

  const text = editor.state.doc.textBetween(from, to, "\n\n", "\n");
  let html = "";

  if (typeof document !== "undefined") {
    const slice = editor.state.doc.slice(from, to);
    const serializer = DOMSerializer.fromSchema(editor.schema);
    const fragment = serializer.serializeFragment(slice.content);
    const container = document.createElement("div");
    container.appendChild(fragment);
    html = container.innerHTML;
  }

  if (!text && !html) return null;
  return { text, html };
}

async function writePayload(payload: ClipboardPayload): Promise<boolean> {
  if (!hasClipboard()) return false;

  if (
    payload.html &&
    typeof ClipboardItem !== "undefined" &&
    typeof navigator.clipboard.write === "function"
  ) {
    try {
      const item = new ClipboardItem({
        "text/plain": new Blob([payload.text], { type: "text/plain" }),
        "text/html": new Blob([payload.html], { type: "text/html" }),
      });
      await navigator.clipboard.write([item]);
      return true;
    } catch {
      // Fall through to the plain-text path below.
    }
  }

  try {
    await navigator.clipboard.writeText(payload.text);
    return true;
  } catch {
    return false;
  }
}

export async function copySelection(editor: Editor): Promise<boolean> {
  const payload = getSelectionPayload(editor);
  if (!payload) return false;
  return writePayload(payload);
}

export async function cutSelection(editor: Editor): Promise<boolean> {
  const copied = await copySelection(editor);
  if (!copied) return false;
  // The selection is deleted only after the clipboard write succeeds, so a
  // failed copy can never destroy content.
  editor.chain().focus().deleteSelection().run();
  return true;
}

export async function readClipboard(): Promise<ClipboardReadResult> {
  if (!hasClipboard()) return { status: "unavailable" };

  if (typeof navigator.clipboard.read === "function") {
    try {
      const items = await navigator.clipboard.read();
      let text = "";
      let html = "";
      for (const item of items) {
        if (!html && item.types.includes("text/html")) {
          html = await (await item.getType("text/html")).text();
        }
        if (!text && item.types.includes("text/plain")) {
          text = await (await item.getType("text/plain")).text();
        }
      }
      if (text || html) return { status: "ok", text, html };
      return { status: "empty" };
    } catch {
      // Permission or format errors fall back to plain text below.
    }
  }

  try {
    const text = await navigator.clipboard.readText();
    return text ? { status: "ok", text, html: "" } : { status: "empty" };
  } catch {
    return { status: "unavailable" };
  }
}

export async function pasteClipboard(editor: Editor): Promise<ClipboardReadResult> {
  // Focus first so both the desktop native paste and the browser fallback
  // target the editor even when the button was activated from the keyboard.
  editor.chain().focus().run();

  // The desktop shell denies clipboard reads to the page but can dispatch a
  // native paste into the focused editor. This keeps rich content and avoids a
  // permission prompt while still requiring an explicit Paste click.
  const pasted = await pasteWithDesktopBridge();
  if (pasted !== null) {
    return pasted ? { status: "ok", text: "", html: "" } : { status: "unavailable" };
  }

  const result = await readClipboard();
  if (result.status !== "ok") return result;

  const chain = editor.chain().focus();
  if (result.html) {
    chain.insertContent(result.html).run();
  } else if (result.text.includes("\n")) {
    // Preserve paragraph boundaries for plain-text multi-line clipboard data.
    const paragraphs = result.text.split(/\r?\n/).map((line) => ({
      type: "paragraph",
      content: line ? [{ type: "text", text: line }] : [],
    }));
    chain.insertContent(paragraphs).run();
  } else {
    chain.command(({ tr, state }) => {
      tr.insertText(result.text, state.selection.from, state.selection.to);
      return true;
    }).run();
  }

  return result;
}
