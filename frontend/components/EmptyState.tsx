"use client";

// Shared empty state: a quiet illustration (concentric rings + the
// surface icon), a title, one honest line, and the one real next
// step as a CTA. Used by profile grids, feed, Explore/search and
// notifications so "nothing here" never looks like a broken page.
export function EmptyState({
  title,
  body,
  action,
  icon,
  className = "",
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`px-6 py-12 text-center ${className}`}>
      <div
        aria-hidden="true"
        className="relative mx-auto flex h-24 w-24 items-center justify-center"
      >
        <span className="absolute inset-0 rounded-full border border-vk-divider dark:border-vk-dark-border" />
        <span className="absolute inset-3 rounded-full bg-vk-violet-soft dark:bg-vk-violet/15" />
        <span className="absolute inset-6 rounded-full bg-white shadow-sm dark:bg-vk-dark-alt" />
        <span className="relative text-vk-violet-ink dark:text-vk-violet-light">
          {icon ?? (
            <svg
              viewBox="0 0 24 24"
              className="h-7 w-7"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          )}
        </span>
      </div>
      <h2 className="mt-4 text-base font-bold text-vk-text dark:text-vk-dark-text">
        {title}
      </h2>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        {body}
      </p>
      {action}
    </div>
  );
}
