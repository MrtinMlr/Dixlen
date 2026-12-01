"use client";

// Dark/light theme: class-based (`dark` on <html>), persisted in
// localStorage. The initial class is set by an inline script in
// layout.tsx before first paint, so there is no flash.

const KEY = "dixlen-theme";

export function currentTheme(): "dark" | "light" {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark")
    ? "dark"
    : "light";
}

export function setTheme(theme: "dark" | "light") {
  document.documentElement.classList.toggle("dark", theme === "dark");
  localStorage.setItem(KEY, theme);
}

export function toggleTheme(): "dark" | "light" {
  const next = currentTheme() === "dark" ? "light" : "dark";
  setTheme(next);
  return next;
}
