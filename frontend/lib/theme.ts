"use client";

// Dark/light theme: class-based (`dark` on <html>), persisted in
// localStorage. The initial class is set by an inline script in
// layout.tsx before first paint, so there is no flash.
//
// This module is the SINGLE source of truth (2026-12-13): every
// surface reads the theme from here (useTheme / currentTheme) and
// every change goes through setTheme/toggleTheme, which apply the
// class, persist, and notify all subscribers. No component keeps
// its own unsynced mirror. A `storage` listener keeps other tabs
// in sync too.

import { useSyncExternalStore } from "react";

export type Theme = "dark" | "light";

const KEY = "dixlen-theme";

function readInitialTheme(): Theme {
  if (typeof document === "undefined") return "light";
  // The layout init script already resolved stored pref /
  // prefers-color-scheme into the class; trust it.
  return document.documentElement.classList.contains("dark")
    ? "dark"
    : "light";
}

let current: Theme = readInitialTheme();
const listeners = new Set<() => void>();
let storageListenerInstalled = false;

function notify() {
  for (const listener of listeners) listener();
}

function apply(theme: Theme) {
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }
}

function installStorageListener() {
  if (storageListenerInstalled || typeof window === "undefined") return;
  storageListenerInstalled = true;
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY) return;
    const next: Theme = event.newValue === "dark" ? "dark" : "light";
    if (next === current) return;
    current = next;
    apply(next);
    notify();
  });
}

export function subscribeTheme(listener: () => void): () => void {
  installStorageListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function currentTheme(): Theme {
  return current;
}

export function setTheme(theme: Theme) {
  apply(theme);
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* theme still applies for this session */
  }
  if (theme !== current) {
    current = theme;
    notify();
  }
}

export function toggleTheme(): Theme {
  const next: Theme = current === "dark" ? "light" : "dark";
  setTheme(next);
  return next;
}

/**
 * Live theme for components. Server snapshot is "light" (the
 * static-export HTML); on hydration React re-reads the real
 * snapshot, so a dark-preference user never sees a stuck light
 * label, and toggling anywhere updates every subscriber at once.
 */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, currentTheme, () => "light");
}
