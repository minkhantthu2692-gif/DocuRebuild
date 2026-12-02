import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";

import {
  addRecentColor,
  colorEquals,
  formatRgb,
  normalizeColor,
  parseRgbInput,
  STANDARD_COLORS,
  THEME_COLORS,
} from "@/lib/editor-color";
import { createEditorExtensions } from "@/lib/editor-extensions";

let editor: Editor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
});

function createEditor(content?: Record<string, unknown>): Editor {
  return new Editor({
    extensions: createEditorExtensions(() => "Start writing"),
    content: content ?? {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "AB" }] }],
    },
  });
}

function selectAll(instance: Editor): void {
  instance.commands.setTextSelection({
    from: 1,
    to: instance.state.doc.content.size - 1,
  });
}

describe("colour values", () => {
  it("normalizes HEX and RGB input to a single stored format", () => {
    expect(normalizeColor("#fff")).toBe("#ffffff");
    expect(normalizeColor("#2563eb")).toBe("#2563eb");
    expect(normalizeColor("rgb(37, 99, 235)")).toBe("#2563eb");
    expect(normalizeColor("rgba(37, 99, 235, 0.5)")).toBe("#2563eb");
    expect(normalizeColor("not-a-colour")).toBe("");
    expect(formatRgb("#2563eb")).toBe("37, 99, 235");
    expect(parseRgbInput("37 99 235")).toEqual({ r: 37, g: 99, b: 235 });
    expect(colorEquals("rgb(37, 99, 235)", "#2563eb")).toBe(true);
  });

  it("keeps recent colours unique and moves a reused colour to the front", () => {
    const colors = addRecentColor([], "#ff0000");
    expect(colors).toEqual(["#ff0000"]);
    expect(addRecentColor(colors, "rgb(255, 0, 0)")).toEqual(["#ff0000"]);
    expect(addRecentColor(colors, "#00ff00")).toEqual(["#00ff00", "#ff0000"]);
  });

  it("ships a full theme grid and ten standard colours", () => {
    expect(THEME_COLORS).toHaveLength(50);
    expect(new Set(THEME_COLORS).size).toBeGreaterThan(10);
    expect(STANDARD_COLORS).toHaveLength(10);
    expect(THEME_COLORS.every((color) => normalizeColor(color) === color)).toBe(true);
  });
});

describe("editor colour formatting", () => {
  it("applies text colour without dropping existing marks", () => {
    editor = createEditor();
    selectAll(editor);

    editor
      .chain()
      .focus()
      .setBold()
      .setFontFamily("Docu Serif")
      .setColor("#2563eb")
      .run();

    const marks = editor.getJSON().content?.[0]?.content?.[0]?.marks ?? [];
    expect(marks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "bold" }),
        expect.objectContaining({
          type: "textStyle",
          attrs: expect.objectContaining({
            color: "#2563eb",
            fontFamily: "Docu Serif",
          }),
        }),
      ]),
    );

    editor.chain().focus().unsetColor().run();
    const afterReset = editor.getJSON().content?.[0]?.content?.[0]?.marks ?? [];
    expect(afterReset).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "bold" }),
        expect.objectContaining({
          type: "textStyle",
          attrs: expect.objectContaining({ fontFamily: "Docu Serif" }),
        }),
      ]),
    );
    expect(editor.getAttributes("textStyle").color).toBeNull();
  });

  it("keeps highlight and text colour on the same selection", () => {
    editor = createEditor();
    selectAll(editor);

    editor
      .chain()
      .focus()
      .setColor("#c00000")
      .setBackgroundColor("#ffff00")
      .run();

    expect(editor.getAttributes("textStyle")).toMatchObject({
      color: "#c00000",
      backgroundColor: "#ffff00",
    });
    expect(editor.getHTML()).toContain("color: rgb(192, 0, 0)");
    expect(editor.getHTML()).toContain("background-color: rgb(255, 255, 0)");

    editor.chain().focus().unsetBackgroundColor().run();
    expect(editor.getAttributes("textStyle")).toMatchObject({
      color: "#c00000",
      backgroundColor: null,
    });
  });

  it("applies different colours across a mixed-colour selection", () => {
    editor = createEditor({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "ABCD" }],
        },
      ],
    });

    editor.chain().focus().setTextSelection({ from: 1, to: 3 }).setColor("#ff0000").run();
    editor.chain().focus().setTextSelection({ from: 3, to: 5 }).setColor("#0000ff").run();

    const html = editor.getHTML();
    expect(html).toContain("color: rgb(255, 0, 0)");
    expect(html).toContain("color: rgb(0, 0, 255)");
    expect(html).toContain("AB");
    expect(html).toContain("CD");
  });

  it("formats text typed at the cursor with the chosen colour", () => {
    editor = createEditor({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "AB" }],
        },
      ],
    });

    editor
      .chain()
      .focus()
      .setTextSelection(3)
      .setColor("#2563eb")
      .insertContent("C")
      .run();

    const html = editor.getHTML();
    expect(html).toContain("C");
    expect(html).toContain("color: rgb(37, 99, 235)");
  });

  it("shades every paragraph touched by a selection and clears it again", () => {
    editor = createEditor({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "First" }],
        },
        {
          type: "paragraph",
          content: [{ type: "text", text: "Second" }],
        },
      ],
    });

    editor
      .chain()
      .focus()
      .setTextSelection({ from: 2, to: 11 })
      .setParagraphShading("#fff2cc")
      .run();

    const paragraphs = editor.getJSON().content ?? [];
    expect(paragraphs[0]?.attrs?.shading).toBe("#fff2cc");
    expect(paragraphs[1]?.attrs?.shading).toBe("#fff2cc");
    expect(editor.getHTML()).toContain("background-color: rgb(255, 242, 204)");

    editor.chain().focus().unsetParagraphShading().run();
    const cleared = editor.getJSON().content ?? [];
    expect(cleared[0]?.attrs?.shading).toBeNull();
    expect(cleared[1]?.attrs?.shading).toBeNull();
  });

  it("round-trips text, highlight and paragraph colours through saved JSON", () => {
    editor = createEditor({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { shading: "#d9e2f3" },
          content: [
            {
              type: "text",
              text: "Coloured",
              marks: [
                {
                  type: "textStyle",
                  attrs: {
                    color: "#c00000",
                    backgroundColor: "#ffff00",
                    fontFamily: "Docu Serif",
                  },
                },
              ],
            },
          ],
        },
      ],
    });

    const saved = editor.getJSON();
    editor.destroy();

    editor = createEditor(saved as unknown as Record<string, unknown>);
    const html = editor.getHTML();
    expect(html).toContain("background-color: rgb(217, 226, 243)");
    expect(html).toContain("color: rgb(192, 0, 0)");
    expect(html).toContain("background-color: rgb(255, 255, 0)");
    expect(editor.getAttributes("textStyle").fontFamily).toBe("Docu Serif");
  });

  it("registers colour, highlight and paragraph shading extensions", () => {
    editor = createEditor();
    const names = new Set(
      editor.extensionManager.extensions.map((extension) => extension.name),
    );
    expect(names.has("color")).toBe(true);
    expect(names.has("backgroundColor")).toBe(true);
    expect(names.has("paragraphShading")).toBe(true);
  });
});
