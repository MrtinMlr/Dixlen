"use client";

// /create deep link: there is no separate create page, every + opens
// the one Create sheet (components/CreateSheet.tsx, mounted by the
// rail). This route goes home and opens that sheet, honouring
// ?kind=post|reel|story, with a manual button if the sheet event was
// somehow missed. Signed-out visitors are sent to /login by the
// Shell gate before this renders.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

function openCreateSheet() {
  const kind = new URLSearchParams(window.location.search).get("kind");
  window.dispatchEvent(
    new CustomEvent("dixlen:create", {
      detail:
        kind === "post" || kind === "reel" || kind === "story"
          ? { kind }
          : {},
    }),
  );
}

export default function CreatePage() {
  const router = useRouter();
  const openedRef = useRef(false);

  useEffect(() => {
    if (openedRef.current) return;
    openedRef.current = true;
    // The rail (and its dixlen:create listener) mounts with the
    // Shell around this page; a short delay lets it register before
    // the event fires, then home replaces this route underneath the
    // open sheet.
    const timer = window.setTimeout(() => {
      openCreateSheet();
      router.replace("/");
    }, 60);
    return () => window.clearTimeout(timer);
  }, [router]);

  return (
    <div className="py-12 text-center">
      <p role="status" className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Opening Create…
      </p>
      <button
        type="button"
        onClick={() => {
          openCreateSheet();
          router.replace("/");
        }}
        className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
      >
        Create a post
      </button>
      <p className="mt-3 text-sm text-vk-text-alt dark:text-vk-dark-muted">
        <Link href="/" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
          Go to your feed
        </Link>
      </p>
    </div>
  );
}
