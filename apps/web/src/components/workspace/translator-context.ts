import { createContext, useContext } from "react";

export type TranslatorInsertHandler = (text: string) => void;

export interface TranslatorPanelControls {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  /** Present only while an editable document is mounted. */
  insertText: TranslatorInsertHandler | null;
  /** Registered by the editor so the panel can append a translation. */
  registerInsert: (handler: TranslatorInsertHandler | null) => () => void;
}

const FALLBACK: TranslatorPanelControls = {
  open: false,
  setOpen: () => undefined,
  toggle: () => undefined,
  insertText: null,
  registerInsert: () => () => undefined,
};

export const TranslatorPanelContext =
  createContext<TranslatorPanelControls>(FALLBACK);

/** The toolbar button is inert when the editor is rendered outside a workspace. */
export function useTranslatorPanel(): TranslatorPanelControls {
  return useContext(TranslatorPanelContext);
}
