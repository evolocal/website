export const SEARCH_AUTOFOCUS_STORAGE_KEY = "evolocal:focus-search-input";

export interface SearchShortcutKeyEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey?: boolean;
  defaultPrevented: boolean;
  isComposing?: boolean;
}

export interface ShortcutTargetElement {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

export function isEditableShortcutTarget(element: ShortcutTargetElement | null | undefined): boolean {
  if (!element) return false;
  const tag = element.tagName?.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (element.isContentEditable) return true;
  if (typeof element.closest === "function") {
    return Boolean(element.closest('[contenteditable="true"], [contenteditable=""]'));
  }
  return false;
}

export function shouldTriggerSearchShortcut(
  event: SearchShortcutKeyEvent,
  activeElement: ShortcutTargetElement | null | undefined,
): boolean {
  if (event.defaultPrevented || event.isComposing) return false;
  if (isEditableShortcutTarget(activeElement)) return false;
  if (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === "k"
  ) {
    return true;
  }
  return event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey;
}

export function requestSearchInputFocus(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(SEARCH_AUTOFOCUS_STORAGE_KEY, "1");
  } catch {
  }
}

export function consumeSearchInputFocusRequest(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const flagged = window.sessionStorage.getItem(SEARCH_AUTOFOCUS_STORAGE_KEY) === "1";
    if (flagged) {
      window.sessionStorage.removeItem(SEARCH_AUTOFOCUS_STORAGE_KEY);
    }
    return flagged;
  } catch {
    return false;
  }
}
