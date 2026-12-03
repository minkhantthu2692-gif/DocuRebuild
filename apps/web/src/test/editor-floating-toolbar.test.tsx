import { Editor } from "@tiptap/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { initI18n } from "@/i18n";
import { createEditorExtensions } from "@/lib/editor-extensions";
import { getSelectionPayload } from "@/lib/editor-clipboard";
import { EditorFloatingToolbar } from "@/components/workspace/editor-floating-toolbar";

const editors: Editor[] = [];

function createEditor() {
  const editor = new Editor({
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
  editors.push(editor);
  return editor;
}

function renderToolbar(editor: Editor) {
  return render(
    <TooltipProvider>
      <EditorFloatingToolbar
        editor={editor}
        fontFamilies={["Inter", "Arial"]}
        recentColors={[]}
        onFontFamily={vi.fn()}
        onRememberColor={vi.fn()}
      />
    </TooltipProvider>,
  );
}

async function selectText(editor: Editor, from = 1, to = 6) {
  act(() => {
    editor.commands.setTextSelection({ from, to });
  });
  return screen.findByTestId("editor-floating-toolbar");
}

beforeAll(async () => {
  initI18n();
  const { i18n } = await import("@/i18n");
  await i18n.changeLanguage("en");
});

afterEach(() => {
  while (editors.length) editors.pop()?.destroy();
  vi.restoreAllMocks();
});

describe("EditorFloatingToolbar", () => {
  it("shows for a text selection and hides when the selection collapses", async () => {
    const editor = createEditor();
    renderToolbar(editor);

    expect(
      screen.queryByTestId("editor-floating-toolbar"),
    ).not.toBeInTheDocument();

    const toolbar = await selectText(editor);
    expect(toolbar).toBeInTheDocument();

    act(() => {
      editor.commands.setTextSelection({ from: 1, to: 1 });
    });

    await waitFor(() =>
      expect(
        screen.queryByTestId("editor-floating-toolbar"),
      ).not.toBeInTheDocument(),
    );
  });

  it("keeps the editor selection when toolbar controls are pressed", async () => {
    const editor = createEditor();
    renderToolbar(editor);
    const toolbar = await selectText(editor);

    const kept = fireEvent.mouseDown(toolbar);

    expect(kept).toBe(false);
    expect(editor.state.selection.from).toBe(1);
    expect(editor.state.selection.to).toBe(6);
  });

  it("applies bold and opens the additional formatting options", async () => {
    const editor = createEditor();
    renderToolbar(editor);
    await selectText(editor);

    fireEvent.click(screen.getByLabelText("Bold"));
    expect(editor.isActive("bold")).toBe(true);

    fireEvent.click(screen.getByLabelText("More formatting options"));
    const more = await screen.findByLabelText("More formatting");

    fireEvent.click(within(more).getByLabelText("Strikethrough"));
    expect(editor.isActive("strike")).toBe(true);
    expect(editor.state.selection.empty).toBe(false);
  });

  it("undoes and redoes formatting from the history section", async () => {
    const editor = createEditor();
    renderToolbar(editor);
    await selectText(editor);

    fireEvent.click(screen.getByLabelText("Bold"));
    expect(editor.isActive("bold")).toBe(true);

    fireEvent.click(screen.getByLabelText("More formatting options"));
    const more = await screen.findByLabelText("More formatting");

    fireEvent.click(within(more).getByRole("button", { name: "Undo" }));
    expect(editor.isActive("bold")).toBe(false);

    fireEvent.click(within(more).getByRole("button", { name: "Redo" }));
    expect(editor.isActive("bold")).toBe(true);
  });

  it("sets a font size from the size menu", async () => {
    const editor = createEditor();
    renderToolbar(editor);
    await selectText(editor);

    fireEvent.click(screen.getByLabelText("Font size"));
    const sizes = await screen.findByRole("dialog", { name: "Font size" });

    fireEvent.click(within(sizes).getByLabelText("Font size 20"));

    expect(editor.getAttributes("textStyle").fontSize).toBe("20px");
    expect(editor.getHTML()).toContain("font-size: 20px");
  });

  it("dismisses when clicking outside the editor and toolbar", async () => {
    const editor = createEditor();
    renderToolbar(editor);
    const toolbar = await selectText(editor);

    fireEvent.pointerDown(document.body);

    await waitFor(() => expect(toolbar).not.toBeInTheDocument());
  });

  it("serializes the current selection for copying", async () => {
    const editor = createEditor();
    renderToolbar(editor);
    await selectText(editor);

    const payload = getSelectionPayload(editor);

    expect(payload?.text).toBe("Hello");
    expect(payload?.html).toContain("Hello");
  });
});
