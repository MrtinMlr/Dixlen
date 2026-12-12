"use client";

import Link from "next/link";
import { assetUrl } from "../lib/asset";
import { IconChat, IconReels, IconUsers } from "./icons";
import { PUBLIC_LINKS } from "./PublicPage";

// Auth shell (Martin, 2026-12-12): Instagram-style landing. Mobile is
// one centered column, no card. Desktop (lg+) widens into two
// columns: hero + product preview/features on the left, the form in
// a quiet card on the right, instead of a narrow strip in empty
// space. Preview uses existing artwork only; no stats, no fake
// users. The form component owns the wordmark and tagline.
const FEATURES = [
  {
    icon: IconUsers,
    title: "Groups and channels",
    body: "Small rooms for the people and topics you actually care about.",
  },
  {
    icon: IconChat,
    title: "Real conversations",
    body: "Direct messages and group chat, without the noise of a giant feed.",
  },
  {
    icon: IconReels,
    title: "Posts, reels and stories",
    body: "Share photos and video with your people, and keep the moments that matter in highlights.",
  },
];

export function LandingShell({
  children,
}: {
  active: "login" | "register";
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-vk-bg px-4 dark:bg-vk-dark-bg lg:px-8">
      <main id="main-content" tabIndex={-1} className="mx-auto grid w-full max-w-[400px] flex-1 content-center py-10 outline-none lg:max-w-6xl lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16 lg:py-16">
        <section className="hidden lg:block" aria-label="About Dixlen">
          <h2 className="max-w-md text-[40px] font-bold leading-[1.12] tracking-tight text-vk-text dark:text-vk-dark-text">
            Your people. Your groups.{" "}
            <span className="text-vk-violet-ink dark:text-vk-violet-light">
              Your place.
            </span>
          </h2>
          <p className="mt-4 max-w-md text-[16px] leading-7 text-vk-text-alt dark:text-vk-dark-muted">
            Dixlen is a community built around small groups and real
            conversation, not endless scrolling.
          </p>
          <img
            src={assetUrl("/landing-community.jpg")}
            alt="People talking together in a community space"
            width={1920}
            height={1280}
            loading="lazy"
            decoding="async"
            className="mt-8 aspect-[16/9] w-full rounded-[18px] border border-vk-border object-cover dark:border-vk-dark-border"
          />
          <ul className="mt-8 space-y-5">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-violet-light">
                  <Icon className="h-5 w-5" />
                </span>
                <span>
                  <span className="block text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                    {title}
                  </span>
                  <span className="mt-0.5 block max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                    {body}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <div className="w-full lg:rounded-[18px] lg:border lg:border-vk-border lg:bg-white lg:p-10 lg:shadow-vk-card dark:lg:border-vk-dark-border dark:lg:bg-vk-dark-card">
          {children}
        </div>
      </main>
      <nav
        aria-label="About Dixlen"
        className="mx-auto flex max-w-2xl flex-wrap items-center justify-center gap-x-1 pb-[calc(0.5rem+env(safe-area-inset-bottom))] text-[13px] font-medium text-vk-text-alt dark:text-vk-dark-muted"
      >
        {PUBLIC_LINKS.map(([href, label]) => (
          <Link key={href} href={href} className="flex min-h-11 items-center px-2.5 hover:underline">
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
