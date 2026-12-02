import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

import { normalizeColor } from "./editor-color";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    paragraphShading: {
      /** Shade every paragraph or heading touched by the current selection. */
      setParagraphShading: (color: string) => ReturnType;
      /** Remove shading from every paragraph or heading in the selection. */
      unsetParagraphShading: () => ReturnType;
    };
  }
}

function blockPositions(
  doc: ProseMirrorNode,
  from: number,
  to: number,
  fallback: number,
): Map<number, ProseMirrorNode> {
  const blocks = new Map<number, ProseMirrorNode>();
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === "paragraph" || node.type.name === "heading") {
      blocks.set(pos, node);
      return false;
    }
    return true;
  });

  if (blocks.size === 0) {
    const position = Math.max(0, Math.min(fallback, doc.content.size));
    const $position = doc.resolve(position);
    for (let depth = $position.depth; depth >= 0; depth -= 1) {
      const node = $position.node(depth);
      if (node.type.name === "paragraph" || node.type.name === "heading") {
        blocks.set($position.before(depth), node);
        break;
      }
    }
  }
  return blocks;
}

/**
 * Paragraph shading is a block attribute rather than a text mark, so Word and
 * PDF can write it as a real paragraph background. The stored value is a
 * canonical hex colour; empty or unsafe values are ignored.
 */
export const ParagraphShading = Extension.create({
  name: "paragraphShading",

  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          shading: {
            default: null,
            parseHTML: (element) =>
              normalizeColor(element.style.backgroundColor) || null,
            renderHTML: (attributes) => {
              const color = normalizeColor(attributes.shading);
              if (!color) return {};
              return { style: `background-color: ${color}` };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setParagraphShading:
        (color) =>
        ({ state, tr, dispatch }) => {
          const normalized = normalizeColor(color);
          if (!normalized) return false;
          const blocks = blockPositions(
            state.doc,
            state.selection.from,
            state.selection.to,
            state.selection.from,
          );
          if (blocks.size === 0) return false;
          if (dispatch) {
            for (const [pos, node] of blocks) {
              tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                shading: normalized,
              });
            }
          }
          return true;
        },

      unsetParagraphShading:
        () =>
        ({ state, tr, dispatch }) => {
          const blocks = blockPositions(
            state.doc,
            state.selection.from,
            state.selection.to,
            state.selection.from,
          );
          if (blocks.size === 0) return false;
          if (dispatch) {
            for (const [pos, node] of blocks) {
              tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                shading: null,
              });
            }
          }
          return true;
        },
    };
  },
});
