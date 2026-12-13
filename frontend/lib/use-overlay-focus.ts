"use client";

// Shared keyboard/focus behaviour for every sheet, menu and
// confirm dialog (accessibility pass, 2026-12-13). One hook so
// surfaces cannot drift apart again:
//
//   - focus moves INTO the overlay when it opens (the panel
//     itself for modal sheets, the first item for menus, or a
//     [data-autofocus] element when a surface marks its safe
//     default, e.g. Cancel on a destructive confirm);
//   - Escape closes it -- only the TOPMOST overlay answers, so a
//     confirm opened inside a sheet closes alone, not both;
//   - modal sheets trap Tab inside the panel; menus move with
//     ArrowUp/ArrowDown/Home/End and Tab closes the menu (focus
//     returns to the trigger first, so the browser's own Tab
//     then steps on from there);
//   - closing returns focus to the element that opened the
//     overlay, unless focus has already moved somewhere
//     deliberate (outside click on another control, a dialog
//     that opened in its place, navigation).
//
// Usage: const panelRef = useOverlayFocus(open, onClose, { mode });
// attach panelRef to the panel/menu element (NOT the backdrop --
// backdrops are tabIndex={-1} buttons and must never take focus).

import { useEffect, useRef } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
  'select:not([disabled]), textarea:not([disabled]), summary, ' +
  '[tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

function focusablesIn(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) =>
      !el.hasAttribute("disabled") &&
      el.getAttribute("aria-hidden") !== "true" &&
      el.getClientRects().length > 0,
  );
}

// Stack of open overlays, topmost last. Only the topmost handles
// Escape/Tab/arrows; lower overlays stay put underneath.
const stack: object[] = [];

export interface OverlayFocusOptions {
  /** "modal" traps Tab; "menu" arrows through items, Tab closes. */
  mode?: "modal" | "menu";
  /**
   * Where focus lands on open: "container" (the panel, for
   * sheets with a title), "first" (first focusable, for menus),
   * or "input" (first text field). A [data-autofocus] element
   * always wins. Defaults: modal -> container, menu -> first.
   */
  initial?: "container" | "first" | "input";
  /**
   * Move focus in on open. Turn off for hover-opened surfaces
   * (reaction pickers) and flip it on when the same surface is
   * opened from the keyboard; Escape/return still apply.
   */
  autoFocus?: boolean;
  /** Set false when the surface owns Escape itself (story viewer). */
  escape?: boolean;
  /**
   * When this value changes while open (menu -> confirm view,
   * sheet -> composer), focus moves to the new view's
   * [data-autofocus] / initial target instead of being dropped
   * on <body> when the clicked row unmounts.
   */
  focusKey?: unknown;
}

export function useOverlayFocus<T extends HTMLElement = HTMLDivElement>(
  open: boolean,
  onClose: () => void,
  options: OverlayFocusOptions = {},
) {
  const panelRef = useRef<T | null>(null);
  const mode = options.mode ?? "modal";
  const initial = options.initial ?? (mode === "menu" ? "first" : "container");
  const autoFocus = options.autoFocus ?? true;
  const escape = options.escape ?? true;
  // Latest callbacks/options without re-running the open effect
  // (callers pass inline onClose; re-running would recapture the
  // "trigger" as an element inside the already-open overlay).
  const stateRef = useRef({ onClose, mode, initial, escape });
  useEffect(() => {
    stateRef.current = { onClose, mode, initial, escape };
  });

  const focusInitial = () => {
    const panel = panelRef.current;
    if (!panel) return;
    const marked = panel.querySelector<HTMLElement>("[data-autofocus]");
    if (marked && marked.getClientRects().length > 0) {
      marked.focus();
      return;
    }
    if (stateRef.current.initial === "container") {
      if (!panel.hasAttribute("tabindex")) panel.tabIndex = -1;
      panel.focus();
      return;
    }
    const items = focusablesIn(panel);
    const target =
      stateRef.current.initial === "input"
        ? (items.find((el) =>
            ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName),
          ) ?? items[0])
        : items[0];
    if (target) target.focus();
    else {
      if (!panel.hasAttribute("tabindex")) panel.tabIndex = -1;
      panel.focus();
    }
  };
  const focusInitialRef = useRef(focusInitial);
  useEffect(() => {
    focusInitialRef.current = focusInitial;
  });

  useEffect(() => {
    if (!open) return;
    const id = {};
    stack.push(id);
    const panelAtOpen = panelRef.current;
    const trigger =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null;

    const onKey = (event: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      const panel = panelRef.current;
      if (!panel) return;
      const { mode: currentMode, escape: escapeOn } = stateRef.current;

      if (event.key === "Escape" && escapeOn) {
        event.preventDefault();
        event.stopPropagation();
        stateRef.current.onClose();
        return;
      }

      if (event.key === "Tab") {
        const items = focusablesIn(panel);
        if (currentMode === "menu") {
          // APG menu pattern: Tab leaves the menu. Put focus back
          // on the trigger and let the browser step from there.
          stateRef.current.onClose();
          trigger?.focus();
          return;
        }
        if (items.length === 0) {
          event.preventDefault();
          panel.focus();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || active === panel)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        } else if (!panel.contains(active)) {
          // Focus escaped (view change dropped it on body, or a
          // programmatic move): pull it back inside.
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
        return;
      }

      if (
        currentMode === "menu" &&
        ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
      ) {
        const items = focusablesIn(panel);
        if (items.length === 0) return;
        // Arrow keys belong to text fields / selects inside a menu.
        const active = document.activeElement as HTMLElement | null;
        if (
          active &&
          ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)
        ) {
          return;
        }
        event.preventDefault();
        const index = active ? items.indexOf(active) : -1;
        const next =
          event.key === "Home"
            ? items[0]
            : event.key === "End"
              ? items[items.length - 1]
              : event.key === "ArrowDown"
                ? items[(index + 1) % items.length]
                : items[(index - 1 + items.length) % items.length];
        next.focus();
      }
    };

    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const at = stack.indexOf(id);
      if (at >= 0) stack.splice(at, 1);
      // Return focus to the trigger -- but only when focus is
      // still inside this overlay (or dropped on body). If the
      // user clicked another control, or a replacement dialog
      // already took focus, leave it where it is.
      const active = document.activeElement;
      const focusInside =
        !active ||
        active === document.body ||
        (panelAtOpen?.contains(active) ?? false);
      if (focusInside && trigger && trigger.isConnected) {
        trigger.focus();
      }
    };
    // Open/close transitions only; see stateRef above.
  }, [open]);

  // Move focus in on open (and when a hover surface is re-opened
  // from the keyboard, autoFocus flips on). Never steal focus
  // that is already inside the panel (autoFocus inputs, etc.).
  useEffect(() => {
    if (!open || !autoFocus) return;
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) {
      focusInitialRef.current();
    }
  }, [open, autoFocus]);

  // View change inside an open overlay (menu -> confirm, sheet
  // -> composer): the clicked row unmounts and focus would fall
  // to body. Move to the new view's marked/initial target.
  const focusKey = options.focusKey;
  const lastFocusKey = useRef<unknown>(focusKey);
  useEffect(() => {
    if (!open) {
      lastFocusKey.current = focusKey;
      return;
    }
    if (lastFocusKey.current === focusKey) return;
    lastFocusKey.current = focusKey;
    const panel = panelRef.current;
    if (!panel) return;
    // Only when the view change actually dropped focus (the
    // clicked row unmounted). If the new view already focused
    // something itself (an autoFocus input), leave it alone.
    const active = document.activeElement;
    if (!active || active === document.body) {
      focusInitialRef.current();
    }
  }, [open, focusKey]);

  return panelRef;
}
