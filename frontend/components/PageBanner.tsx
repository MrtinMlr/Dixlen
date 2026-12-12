import type { ReactNode } from "react";

// Quiet page header (2026-12-11 redesign). This replaces the old
// template section banner (gradient image, oversized section icon,
// white display title) that made every secondary page read like a
// forum template instead of a social app. Social products use a
// plain title row: title, one line of context, at most one primary
// action, then content. The `art` prop is kept so existing callers
// do not change; it no longer renders decorative artwork.

export type BannerArtKind =
  | "feed"
  | "groups"
  | "members"
  | "friends"
  | "forums"
  | "shop"
  | "default";

export function PageBanner({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  art?: BannerArtKind;
  action?: ReactNode;
}) {
  return (
    <header
      className={`flex-wrap items-end justify-between gap-x-4 gap-y-3 pb-4 pt-1 ${
        action ? "flex" : "hidden lg:flex"
      }`}
    >
      {/* Mobile shows the title in the Instagram-style header instead. */}
      <div className="hidden min-w-0 lg:block">
        <h1 className="text-[22px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-1 max-w-[560px] text-sm text-vk-text-alt dark:text-vk-dark-muted">
            {subtitle}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}
