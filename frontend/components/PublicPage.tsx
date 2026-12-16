"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAuth } from "../lib/auth";
import { profileHref } from "../lib/profile-link";
import { DixlenLogo } from "./DixlenLogo";
import { PUBLIC_LINKS } from "../lib/public-links";

// Shared shell for the public, signed-out pages (About, Contact, FAQ,
// Guidelines, Changelog). Same quiet card language as Privacy/Terms,
// plus one footer that links every public page so none of them is a
// dead end. Content stays honest: no stats, no testimonials, no
// invented contact details.


export function PublicFooter({ current }: { current?: string }) {
  return (
    <footer className="mt-10 border-t border-vk-border pt-4 dark:border-vk-dark-border">
      <nav
        aria-label="About Dixlen"
        className="flex flex-wrap items-center gap-x-1 gap-y-1 text-[13px] font-medium text-vk-text-alt dark:text-vk-dark-muted"
      >
        {PUBLIC_LINKS.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            aria-current={current === href ? "page" : undefined}
            className={`flex min-h-11 items-center px-2.5 hover:underline ${
              current === href
                ? "font-bold text-vk-text dark:text-vk-dark-text"
                : ""
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>
      <p className="mt-2 px-2.5 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
        Dixlen is an independent, open-source community. The code is on{" "}
        <a
          href="https://github.com/MrtinMlr/Dixlen"
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
        >
          GitHub
        </a>{" "}
        under the AGPL-3.0 license.
      </p>
    </footer>
  );
}

export function PublicPage({
  title,
  intro,
  current,
  children,
}: {
  title: string;
  intro: string;
  current: string;
  children: ReactNode;
}) {
  const { user, realUser, loading } = useAuth();
  const signedIn = Boolean(realUser ?? user);
  const username = realUser?.username ?? user?.username;
  return (
    <div className="mx-auto max-w-[680px] px-4 py-8 sm:px-6">
      <header className="mb-8 flex min-h-11 items-center justify-between gap-4">
        <Link
          href="/"
          className="flex min-h-11 items-center gap-2 text-lg font-bold tracking-tight text-vk-text hover:underline dark:text-vk-dark-text"
        >
          <DixlenLogo className="h-8 w-8" />
          Dixlen
        </Link>
        <span className="flex items-center gap-1 text-sm font-semibold">
          {loading ? null : signedIn ? (
            <>
              <Link
                href="/"
                className="flex min-h-11 items-center px-2 text-vk-violet-ink hover:underline dark:text-vk-violet-light"
              >
                Open Dixlen
              </Link>
              {username && (
                <Link
                  href={profileHref(username)}
                  className="flex min-h-11 items-center px-2 text-vk-violet-ink hover:underline dark:text-vk-violet-light"
                >
                  @{username}
                </Link>
              )}
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="flex min-h-11 items-center px-2 text-vk-violet-ink hover:underline dark:text-vk-violet-light"
              >
                Log in
              </Link>
              <Link
                href="/register"
                className="flex min-h-11 items-center px-2 text-vk-violet-ink hover:underline dark:text-vk-violet-light"
              >
                Create account
              </Link>
            </>
          )}
        </span>
      </header>
      <h1 className="text-[22px] font-bold text-vk-text dark:text-vk-dark-text">
        {title}
      </h1>
      <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        {intro}
      </p>
      <div className="dx-card mt-6 space-y-6 p-5 text-[15px] leading-7 text-vk-text sm:p-7 dark:text-vk-dark-text">
        {children}
      </div>
      <PublicFooter current={current} />
    </div>
  );
}

export function PublicSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h2 className="text-base font-bold">{title}</h2>
      <div className="mt-2 space-y-3 text-vk-text-alt dark:text-vk-dark-muted">
        {children}
      </div>
    </section>
  );
}
