"use client";

import Link from "next/link";
import { assetUrl } from "../lib/asset";
import { PUBLIC_LINKS } from "../lib/public-links";

// Auth shell (Martin, 2026-12-12): Instagram-style landing. Mobile is
// one centered column, no card. Desktop (lg+) widens into two
// columns: hero + product preview/features on the left, the form in
// a quiet card on the right, instead of a narrow strip in empty
// space. Preview uses existing artwork only; no stats, no fake
// users. The form component owns the wordmark and tagline.
//
// Antislop pass (Martin approved, 2026-12-13): one specific headline
// instead of a slogan, neutral product copy (
// international platform), no decorative icon tiles, and no equal
// feature rows. The most important feature, private encrypted chat,
// is shown in full with its limits; the rest is a plain list. Every
// claim here is checkable: DM text encryption and its limits are in
// lib/chat-crypto.ts, the code is public under AGPL-3.0, and there
// are no ads or advertising cookies (see the Privacy page).
const SECONDARY = [
  {
    title: "Groups and channels",
    body: "Run a small group or channel for the people who actually follow your work.",
  },
  {
    title: "Posts, reels and stories",
    body: "Share photos and video with your people, and keep the moments that matter in highlights.",
  },
];

export function LandingShell({
  active,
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
            Your DM text, readable by{" "}
            <span className="text-vk-violet-ink dark:text-vk-violet-light">
              exactly two people.
            </span>
          </h2>
          <p className="mt-4 max-w-md text-[16px] leading-7 text-vk-text-alt dark:text-vk-dark-muted">
            Dixlen is an open social community. Post your work, run
            your own group or
            channel, and talk to people directly, with no ads in
            between.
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
          <div className="mt-8 rounded-[18px] border border-vk-border bg-white p-6 dark:border-vk-dark-border dark:bg-vk-dark-card">
            <h3 className="text-[17px] font-bold text-vk-text dark:text-vk-dark-text">
              Private chat, with the limits stated
            </h3>
            <p className="mt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              When you and the other person both have encryption keys,
              DM text is encrypted on your device before it leaves it.
              The server stores ciphertext it cannot read, so a leaked
              database does not hand over the conversation.
            </p>
            <p className="mt-3 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              What it does not cover: media files, and group or channel
              messages, which are members-only but not end-to-end
              encrypted. If the other person has no key yet, the app
              labels the chat instead of pretending it is encrypted.
            </p>
          </div>
          <ul className="mt-6">
            {SECONDARY.map(({ title, body }) => (
              <li
                key={title}
                className="border-t border-vk-border py-4 text-sm leading-6 dark:border-vk-dark-border"
              >
                <span className="font-bold text-vk-text dark:text-vk-dark-text">
                  {title}.{" "}
                </span>
                <span className="text-vk-text-alt dark:text-vk-dark-muted">
                  {body}
                </span>
              </li>
            ))}
            <li className="border-t border-vk-border py-4 text-sm leading-6 dark:border-vk-dark-border">
              <span className="font-bold text-vk-text dark:text-vk-dark-text">
                Check the code yourself.{" "}
              </span>
              <span className="text-vk-text-alt dark:text-vk-dark-muted">
                Dixlen is open source under AGPL-3.0, with no ads and no
                advertising cookies. Anyone can read how it works on{" "}
                <a
                  href="https://github.com/MrtinMlr/Dixlen"
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
                >
                  GitHub
                </a>
                .
              </span>
            </li>
          </ul>
        </section>
        <div
          role="region"
          aria-label={active === "register" ? "Create account" : "Log in"}
          className="w-full lg:rounded-[18px] lg:border lg:border-vk-border lg:bg-white lg:p-10 lg:shadow-vk-card dark:lg:border-vk-dark-border dark:lg:bg-vk-dark-card"
        >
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
