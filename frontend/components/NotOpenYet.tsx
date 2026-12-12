// Shared honest empty state for sections that have no backend yet
// (forums, blog, events, streams, marketplace, quests, badges,
// ranks, credits, notifications). No sample people, posts or
// numbers: the page says plainly that the section is not connected
// yet. Routes stay alive so old links land here instead of a 404.
import Link from "next/link";

// The shared quiet page header lives in ./PageBanner.
export { PageBanner } from "./PageBanner";

export function NotOpenYet({
  title,
  text,
  actionHref = "/",
  actionLabel = "Back to the feed",
}: {
  title: string;
  text: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="dx-card mx-auto max-w-xl px-6 py-12 text-center">
      <h1 className="text-xl font-bold text-vk-text dark:text-vk-dark-text">{title}</h1>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        {text}
      </p>
      <Link href={actionHref} className="dx-btn dx-btn-primary mt-6">
        {actionLabel}
      </Link>
    </div>
  );
}
