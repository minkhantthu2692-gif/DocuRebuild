import FontFamily from "@tiptap/extension-font-family";
import { InlineMath } from "@tiptap/extension-mathematics";
import FontSize from "@tiptap/extension-text-style/font-size";
import Placeholder from "@tiptap/extension-placeholder";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { TableKit } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import {
  BackgroundColor,
  Color,
  TextStyle,
} from "@tiptap/extension-text-style";
import StarterKit from "@tiptap/starter-kit";

import { ParagraphShading } from "./editor-paragraph-shading";
import { NumberedBlockMath } from "./editor-equation";
import { EquationReference } from "./editor-equation-reference";
import { FootnoteNode } from "./editor-footnote";
import { FigureNode } from "./editor-figure";
import { InlineImageNode } from "./editor-inline-image";
import { FigureReference } from "./editor-reference";
import { normalizeLinkUrl } from "./link";

/**
 * Footnote markers are also rendered as `<sup>`, so the superscript mark must
 * not claim them: the footnote atom owns that element and stores the note text
 * in it. Without this guard a pasted or re-parsed document would turn a
 * footnote into a plain superscript and silently drop the note.
 */
const SuperscriptWithFootnotes = Superscript.extend({
  parseHTML() {
    const ownsFootnote = (value: unknown): boolean => {
      const element = value as HTMLElement | null | undefined;
      return Boolean(
        element &&
          typeof element.hasAttribute === "function" &&
          (element.hasAttribute("data-footnote-id") ||
            element.hasAttribute("data-footnote-text")),
      );
    };

    return [
      {
        tag: "sup",
        getAttrs: (value) => (ownsFootnote(value) ? false : null),
      },
      {
        style: "vertical-align",
        getAttrs: (value) => (value === "super" ? null : false),
      },
    ];
  },
});

/**
 * One extension list for the workspace editor and the editor tests, so a table
 * or node cannot work in a test while being missing from the real editor.
 */
export function createEditorExtensions(placeholder: () => string) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      underline: {},
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        HTMLAttributes: {
          rel: "noopener noreferrer nofollow",
          target: "_blank",
        },
        // Pasted and auto-detected links must follow the same policy as the
        // dialog, otherwise a non-http target could enter around it.
        isAllowedUri: (url) => normalizeLinkUrl(url) !== null,
      },
    }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    // Per-selection typography. TextStyle stores the mark; FontFamily adds the
    // fontFamily attribute that Word and PDF exports read from the saved JSON.
    TextStyle,
    FontFamily,
    // Font size shares the textStyle mark too, so a size change strips neither
    // the family nor the colour of the selected text.
    FontSize,
    // Colour is stored on the same textStyle mark as the family, so selecting
    // a colour never replaces an existing font and vice versa. Paragraph
    // shading is a block attribute so Word and PDF can export a real
    // paragraph background instead of a span.
    Color,
    BackgroundColor,
    ParagraphShading,
    // Scientific notation marks. Their Mod-. and Mod-, shortcuts match the
    // superscript/subscript controls in the toolbar. Superscript is the guarded
    // variant so footnote markers keep parsing as footnote atoms.
    SuperscriptWithFootnotes,
    Subscript,
    // Column resizing is deliberately off: stored pixel widths would make the
    // document layout depend on one screen size, and Markdown cannot keep them.
    TableKit.configure({
      table: {
        resizable: false,
        HTMLAttributes: { class: "doc-table" },
      },
    }),
    FigureNode,
    // An inline image is a paragraph-level atom for small pictures in a
    // sentence. It stores only src/alt and never claims a caption or number.
    InlineImageNode,
    // Inline references resolve to a numbered figure by id. The stored node keeps
    // only the target id; the visible "Figure n" is computed, so a moved figure
    // renumbers its references and a deleted one becomes an explicit missing marker.
    FigureReference,
    // Equation references use the same inline atom pattern and resolve their
    // number from the document, so a renumbered equation updates its citations.
    EquationReference,
    // A footnote stores its own text and gets a generated document-order number.
    // The number is never saved, so inserting or deleting a note renumbers the rest.
    FootnoteNode,
    // Display equations only. The saved document keeps the LaTeX source and an
    // optional number flag; numbering is rendered from document order, and a
    // single block atom avoids dollar-sign input rules rewriting currency text.
    // Invalid LaTeX is shown as its source instead of disappearing silently.
    NumberedBlockMath.configure({
      katexOptions: { throwOnError: true, strict: "ignore" },
    }),
    // Inline math is inserted only from the dialog. The extension's automatic
    // `$$...$$` input rule would rewrite typed prose without asking, so it is
    // disabled here instead of surprising the user mid-sentence.
    InlineMath.extend({ addInputRules: () => [] }).configure({
      katexOptions: { throwOnError: true, strict: "ignore" },
    }),
    Placeholder.configure({ placeholder }),
  ];
}
