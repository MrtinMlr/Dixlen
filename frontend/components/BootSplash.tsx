"use client";

import { useEffect, useRef, useState } from "react";
import { DixlenLogo } from "./DixlenLogo";

// Boot splash (2026-12-13): the installed PWA used to open on a dry,
// oversized generated splash. This in-app layer takes over the moment
// the page paints: modest centered mark, gentle scale/fade in,
// wordmark under it, then a smooth fade-out once auth has resolved
// (Shell passes `ready`). A minimum hold keeps it from flickering on
// fast loads; a hard cap guarantees it never traps the user even if
// auth hangs. Reduced-motion is honored by the global rule in
// globals.css, which collapses every animation/transition here.
const MIN_HOLD_MS = 650;
const MAX_HOLD_MS = 6000;
const FADE_MS = 380;

// Shell remounts this across its loading -> app transition; module
// state keeps one continuous splash per page load instead of a
// second hold over the feed.
let splashStartedAt: number | null = null;
let splashSettled = false;

export function BootSplash({ ready }: { ready: boolean }) {
  const [phase, setPhase] = useState<"in" | "out" | "gone">(
    splashSettled ? "gone" : "in",
  );
  if (splashStartedAt === null) splashStartedAt = Date.now();
  const startedAt = useRef(splashStartedAt);

  useEffect(() => {
    if (phase !== "in") return;
    const elapsed = Date.now() - startedAt.current;
    if (ready && elapsed >= MIN_HOLD_MS) {
      setPhase("out");
      return;
    }
    const wait = ready
      ? MIN_HOLD_MS - elapsed
      : MAX_HOLD_MS - elapsed;
    if (wait <= 0) {
      setPhase("out");
      return;
    }
    const t = window.setTimeout(() => setPhase("out"), wait);
    return () => window.clearTimeout(t);
  }, [ready, phase]);

  useEffect(() => {
    if (phase !== "out") return;
    splashSettled = true;
    const t = window.setTimeout(() => setPhase("gone"), FADE_MS);
    return () => window.clearTimeout(t);
  }, [phase]);

  if (phase === "gone") return null;

  return (
    <div
      aria-hidden="true"
      className={`dx-splash fixed inset-0 z-[100] flex flex-col items-center justify-center bg-vk-bg dark:bg-vk-dark-bg ${
        phase === "out" ? "dx-splash-out pointer-events-none" : ""
      }`}
    >
      <div className="dx-splash-mark flex flex-col items-center">
        <DixlenLogo className="h-24 w-24 drop-shadow-[0_12px_32px_rgba(97,93,250,0.28)]" />
        <span className="mt-5 text-[26px] font-bold tracking-tight text-vk-text dark:text-vk-dark-text">
          Dixlen
        </span>
      </div>
      <div className="dx-splash-bar absolute bottom-[max(3rem,env(safe-area-inset-bottom))] h-[3px] w-24 overflow-hidden rounded-full bg-vk-border dark:bg-vk-dark-border">
        <span className="dx-splash-bar-fill block h-full w-1/3 rounded-full bg-vk-violet" />
      </div>
    </div>
  );
}
