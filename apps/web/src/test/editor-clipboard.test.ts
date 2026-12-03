import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  cutSelection,
  getSelectionPayload,
  pasteClipboard,
} from "@/lib/editor-clipboard";
import { createEditorExtensions } from "@/lib/editor-extensions";

function createEditor() {
  return new Editor({
    extensions: createEditorExtensions(() => ""),
    content: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Hello floating world" }],
        },
      ],
    },
  });
}

function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(window, "docurebuild");
  vi.restoreAllMocks();
});

describe("editor clipboard", () => {
  it("writes the selection as HTML and plain text", () => {
    const editor = createEditor();
    editor.commands.setTextSelection({ from: 1, to: 6 });

    const payload = getSelectionPayload(editor);
    editor.destroy();

    expect(payload?.text).toBe("Hello");
    expect(payload?.html).toContain("Hello");
  });

  it("deletes the selection only after the clipboard write succeeds", async () => {
    const editor = createEditor();
    editor.commands.setTextSelection({ from: 1, to: 6 });
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);

    const cut = await cutSelection(editor);

    expect(cut).toBe(true);
    expect(writeText).toHaveBeenCalledWith("Hello");
    expect(editor.getText()).toBe(" floating world");
    editor.destroy();
  });

  it("delegates paste to the desktop bridge without reading the clipboard", async () => {
    const editor = createEditor();
    editor.commands.setTextSelection({ from: 1, to: 1 });
    const paste = vi.fn().mockResolvedValue(true);
    window.docurebuild = { platform: "desktop", version: "test", paste };

    const result = await pasteClipboard(editor);

    expect(paste).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("ok");
    editor.destroy();
  });

  it("keeps the selection when the clipboard write fails", async () => {
    const editor = createEditor();
    editor.commands.setTextSelection({ from: 1, to: 6 });
    mockClipboard(vi.fn().mockRejectedValue(new Error("denied")));

    const cut = await cutSelection(editor);

    expect(cut).toBe(false);
    expect(editor.getText()).toBe("Hello floating world");
    editor.destroy();
  });
});
