import { createContext, useContext } from "react";

/** Editor operations the reconstruction panel may request. */
export interface ReconstructionEditorBridge {
  /** Append reconstructed text at the end of the document. */
  insertText: (text: string) => void;
  /**
   * Replace the current editor selection, or insert at the cursor when the
   * selection is empty. Returns false when the editor refused the edit.
   */
  replaceSelection: (text: string) => boolean;
  /** The current selection as plain text, or an empty string. */
  getSelectionText: () => string;
  /** Bounded surrounding document context, excluding `anchor` when found. */
  getContextText: (anchor?: string) => string;
}

export interface ReconstructionPanelControls {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  /** Present only while an editable document is mounted. */
  bridge: ReconstructionEditorBridge | null;
  /** Registered by the editor so the panel can read and edit the document. */
  registerBridge: (
    bridge: ReconstructionEditorBridge | null,
  ) => () => void;
}

const FALLBACK: ReconstructionPanelControls = {
  open: false,
  setOpen: () => undefined,
  toggle: () => undefined,
  bridge: null,
  registerBridge: () => () => undefined,
};

export const ReconstructionPanelContext =
  createContext<ReconstructionPanelControls>(FALLBACK);

/** The toolbar button is inert when the editor is rendered outside a workspace. */
export function useReconstructionPanel(): ReconstructionPanelControls {
  return useContext(ReconstructionPanelContext);
}
