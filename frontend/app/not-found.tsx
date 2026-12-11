import Link from "next/link";

export const metadata = {
  title: "Page not found | Dixlen",
};

export default function NotFound() {
  return (
    <div className="dx-card mx-auto max-w-xl px-6 py-12 text-center">
      <h1 className="text-xl font-bold text-vk-text dark:text-vk-dark-text">
        This page does not exist
      </h1>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        The link may be old, or the page may have moved.
      </p>
      <Link href="/" className="dx-btn dx-btn-primary mt-6">
        Go to the feed
      </Link>
    </div>
  );
}
