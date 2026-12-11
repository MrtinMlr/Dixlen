"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { assetUrl } from "../lib/asset";

// Sign-in shell. Desktop: the community photo on the left, the form
// on the right. Mobile: the photo shrinks to a short banner so the
// form is on screen straight away instead of below a tall image.
// No gradient fallback, no marketing copy, and no duplicate
// sign-in/create-account toggle under the card: each form already
// links to the other one.
export function LandingShell({
  children,
}: {
  active: "login" | "register";
  children: React.ReactNode;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);

  return (
    <div className="grid min-h-screen bg-vk-bg dark:bg-vk-dark-bg lg:grid-cols-[1.1fr_1fr]">
      <div className="relative h-36 sm:h-44 lg:h-auto lg:min-h-screen">
        {photoFailed ? (
          <div className="absolute inset-0 bg-vk-violet-soft dark:bg-vk-dark-alt" aria-hidden="true" />
        ) : (
          <Image
            src={assetUrl("/landing-community.jpg")}
            alt="Five friends laughing together on a grassy hill at sunset"
            fill
            sizes="(max-width: 1024px) 100vw, 55vw"
            className="object-cover"
            priority
            onError={() => setPhotoFailed(true)}
          />
        )}
        <div className="absolute left-4 top-4 flex items-center gap-2 sm:left-6 sm:top-6 lg:left-8 lg:top-8">
          <span className="hex-clip flex h-9 w-8 items-center justify-center bg-vk-violet text-xl font-bold text-white">
            D
          </span>
          <span className="text-xl font-bold tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]">
            Dixlen
          </span>
        </div>
        <p className="absolute bottom-8 left-8 hidden max-w-sm text-lg font-semibold leading-7 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)] lg:block">
          A place for the people you actually like talking to.
        </p>
      </div>

      <div className="flex items-start justify-center px-4 py-6 sm:px-8 lg:items-center lg:py-10">
        <div className="w-full max-w-[440px]">
          <div className="dx-card p-5 sm:p-8">{children}</div>
          <nav
            aria-label="Legal"
            className="mt-2 flex items-center justify-center gap-2 text-[13px] font-medium text-vk-text-alt dark:text-vk-dark-muted"
          >
            <Link href="/privacy" className="flex min-h-11 items-center px-3 hover:underline">
              Privacy
            </Link>
            <Link href="/terms" className="flex min-h-11 items-center px-3 hover:underline">
              Terms
            </Link>
          </nav>
        </div>
      </div>
    </div>
  );
}
