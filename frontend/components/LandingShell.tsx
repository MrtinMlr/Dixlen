"use client";

import Link from "next/link";

// Auth shell (Martin, 2026-12-12): Instagram-style landing — one
// centered column, no photo split, no card. The form component owns
// the wordmark and tagline; this shell only centers it and keeps the
// legal links quiet at the bottom.
export function LandingShell({
  children,
}: {
  active: "login" | "register";
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-vk-bg px-4 dark:bg-vk-dark-bg">
      <main className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-10">
        {children}
      </main>
      <nav
        aria-label="Legal"
        className="mx-auto flex items-center justify-center gap-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] text-[13px] font-medium text-vk-text-alt dark:text-vk-dark-muted"
      >
        <Link href="/privacy" className="flex min-h-11 items-center px-3 hover:underline">
          Privacy
        </Link>
        <Link href="/terms" className="flex min-h-11 items-center px-3 hover:underline">
          Terms
        </Link>
      </nav>
    </div>
  );
}
