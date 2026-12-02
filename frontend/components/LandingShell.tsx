"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { assetUrl } from "../lib/asset";

// Landing / sign-in shell: an asymmetric split. Left, the real photo —
// five friends at golden hour, the one rich moment on the page. Right,
// the plain form box on a quiet warm-neutral surface. No gradient
// background, no hex pattern, no glow blobs, no marketing copy.
//
// If the photo fails to load (it is a static asset that may not be
// deployed yet — e.g. the GitHub Pages demo before its binary upload),
// fall back to a brand gradient so the page never shows a broken
// image; the logo and tagline stay put.
export function LandingShell({
  active,
  children,
}: {
  active: "login" | "register";
  children: React.ReactNode;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);

  return (
    <div className="grid min-h-screen bg-[#faf9f7] dark:bg-vk-dark-bg lg:grid-cols-[1.1fr_1fr]">
      {/* Photo side */}
      <div className="relative min-h-[280px] lg:min-h-screen">
        {photoFailed ? (
          <div
            className="absolute inset-0 bg-gradient-to-br from-vk-violet via-vk-violet-dark to-vk-cyan"
            aria-hidden="true"
          />
        ) : (
          <Image
            // next/image with `unoptimized` (demo config) passes src
            // through untouched, so the basePath must be baked in here.
            src={assetUrl("/landing-community.jpg")}
            alt="Five friends laughing together on a grassy hill at sunset"
            fill
            sizes="(max-width: 1024px) 100vw, 55vw"
            className="object-cover"
            priority
            onError={() => setPhotoFailed(true)}
          />
        )}
        <div className="absolute left-6 top-6 flex items-center gap-2 lg:left-8 lg:top-8">
          <span className="hex-clip flex h-9 w-8 items-center justify-center bg-vk-violet font-display text-xl font-black text-white">
            D
          </span>
          <span className="font-display text-xl font-bold tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]">
            Dixlen
          </span>
        </div>
        <p className="absolute bottom-6 left-6 max-w-sm text-lg font-semibold leading-7 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)] lg:bottom-10 lg:left-8">
          A place for the people you actually like talking to.
        </p>
      </div>

      {/* Form side */}
      <div className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-[440px]">
          <div className="rounded-2xl border border-vk-border bg-white p-6 shadow-vk-over sm:p-8 dark:border-vk-dark-border dark:bg-vk-dark-card">
            {children}
          </div>
          <div className="mt-6 flex items-center justify-center gap-4 text-xs font-medium text-vk-text-alt2">
            <Link href="/privacy" className="hover:underline">
              Privacy
            </Link>
            <Link href="/terms" className="hover:underline">
              Terms
            </Link>
          </div>
          <div className="mt-4 flex justify-center gap-1">
            <Link
              href="/login"
              className={`rounded-[10px] px-4 py-2 text-sm font-semibold transition-colors ${
                active === "login"
                  ? "bg-vk-violet/10 text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light"
                  : "text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
              }`}
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className={`rounded-[10px] px-4 py-2 text-sm font-semibold transition-colors ${
                active === "register"
                  ? "bg-vk-violet/10 text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light"
                  : "text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
              }`}
            >
              Create account
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
