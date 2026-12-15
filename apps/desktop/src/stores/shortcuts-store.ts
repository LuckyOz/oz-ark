import { create } from "zustand";

export interface ShortcutBinding {
  key: string; // lowercase key name (e.g. "n", "enter", "\\")
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
}

export interface ShortcutAction {
  id: string;
  defaultBinding: ShortcutBinding;
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

function binding(key: string, opts?: { shift?: boolean; alt?: boolean }): ShortcutBinding {
  return { key, ctrl: true, shift: opts?.shift ?? false, alt: opts?.alt ?? false };
}

export const SHORTCUT_ACTIONS: ShortcutAction[] = [
  { id: "newTab", defaultBinding: binding("n") },
  { id: "newWindow", defaultBinding: binding("n", { shift: true }) },
  { id: "closeTab", defaultBinding: binding("w") },
  { id: "save", defaultBinding: binding("s") },
  { id: "send", defaultBinding: binding("enter") },
  { id: "settings", defaultBinding: binding(",") },
  { id: "curlImport", defaultBinding: binding("i") },
  { id: "commandPalette", defaultBinding: binding("k") },
  { id: "focusUrl", defaultBinding: binding("l") },
  { id: "focusEnv", defaultBinding: binding("e") },
  { id: "toggleSidebar", defaultBinding: binding("\\") },
  { id: "toggleZen", defaultBinding: binding(".") },
  { id: "undo", defaultBinding: binding("z") },
  { id: "redo", defaultBinding: binding("z", { shift: true }) },
];

function bindingMatchesEvent(b: ShortcutBinding, e: KeyboardEvent): boolean {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  return (
    b.key === e.key.toLowerCase() &&
    b.ctrl === mod &&
    b.shift === e.shiftKey &&
    b.alt === e.altKey
  );
}

interface ShortcutsState {
  matchShortcut: (e: KeyboardEvent) => string | null;
}

export const useShortcutsStore = create<ShortcutsState>(() => ({
  matchShortcut: (e: KeyboardEvent) => {
    for (const action of SHORTCUT_ACTIONS) {
      if (bindingMatchesEvent(action.defaultBinding, e)) {
        return action.id;
      }
    }
    return null;
  },
}));
