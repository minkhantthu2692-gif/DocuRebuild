import { createContext, useContext } from "react";

export interface AssistantPanelControls {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
}

const FALLBACK: AssistantPanelControls = {
  open: false,
  setOpen: () => undefined,
  toggle: () => undefined,
};

export const AssistantPanelContext = createContext<AssistantPanelControls>(FALLBACK);

/** The toolbar button is inert when the editor is rendered outside a workspace. */
export function useAssistantPanel(): AssistantPanelControls {
  return useContext(AssistantPanelContext);
}
