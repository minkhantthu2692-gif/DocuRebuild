import type { Editor } from "@tiptap/react";

export interface FloatingRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

export interface FloatingSize {
  width: number;
  height: number;
}

export interface FloatingViewport {
  width: number;
  height: number;
}

export type FloatingPlacement = "above" | "below";

export interface FloatingPosition {
  top: number;
  left: number;
  placement: FloatingPlacement;
}

export const FLOATING_MARGIN = 8;
export const FLOATING_GAP = 8;

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Place a floating surface near a selection rectangle. The surface prefers the
 * space above the text so it does not cover the selection, then falls back
 * below, and finally clamps inside the viewport on both axes.
 */
export function computeFloatingPosition(
  rect: FloatingRect,
  size: FloatingSize,
  viewport: FloatingViewport,
  options: { margin?: number; gap?: number } = {},
): FloatingPosition {
  const margin = options.margin ?? FLOATING_MARGIN;
  const gap = options.gap ?? FLOATING_GAP;
  const maxLeft = Math.max(margin, viewport.width - size.width - margin);
  const maxTop = Math.max(margin, viewport.height - size.height - margin);

  const centered = rect.left + (rect.right - rect.left) / 2 - size.width / 2;
  const left = clampNumber(centered, margin, maxLeft);

  const fitsAbove = rect.top - size.height - gap >= margin;
  const fitsBelow = rect.bottom + gap + size.height <= viewport.height - margin;
  let placement: FloatingPlacement = "above";
  let top = rect.top - size.height - gap;

  if (!fitsAbove) {
    if (fitsBelow) {
      placement = "below";
      top = rect.bottom + gap;
    } else {
      const spaceAbove = rect.top - margin;
      const spaceBelow = viewport.height - rect.bottom - margin;
      placement = spaceBelow > spaceAbove ? "below" : "above";
      top =
        placement === "below"
          ? rect.bottom + gap
          : rect.top - size.height - gap;
    }
  }

  return {
    top: clampNumber(top, margin, maxTop),
    left,
    placement,
  };
}

export function rectFromElement(element: Element): FloatingRect {
  const rect = element.getBoundingClientRect();
  return {
    top: rect.top,
    left: rect.left,
    right: rect.right,
    bottom: rect.bottom,
  };
}

/**
 * The DOM selection's range gives a real multi-line bounding box. ProseMirror
 * coordinates are the fallback for environments where the DOM selection is not
 * present (for example immediately after a programmatic selection change).
 */
export function getEditorSelectionRect(editor: Editor): FloatingRect | null {
  const { from, to, empty } = editor.state.selection;
  if (empty || from === to) return null;

  if (typeof window !== "undefined") {
    const selection = window.getSelection();
    if (
      selection &&
      selection.rangeCount > 0 &&
      selection.anchorNode &&
      (editor.view.dom.contains(selection.anchorNode) ||
        (selection.focusNode && editor.view.dom.contains(selection.focusNode)))
    ) {
      const rangeRect = selection.getRangeAt(0).getBoundingClientRect();
      if (rangeRect.width > 0 || rangeRect.height > 0) {
        return {
          top: rangeRect.top,
          left: rangeRect.left,
          right: rangeRect.right,
          bottom: rangeRect.bottom,
        };
      }
    }
  }

  try {
    const start = editor.view.coordsAtPos(from);
    const end = editor.view.coordsAtPos(to);
    return {
      top: Math.min(start.top, end.top),
      left: Math.min(start.left, end.left),
      right: Math.max(start.right, end.right),
      bottom: Math.max(start.bottom, end.bottom),
    };
  } catch {
    return null;
  }
}
