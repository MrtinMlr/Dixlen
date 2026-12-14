"use client";

// Link preview card under a post caption (audit batch B). Fetches
// lazily when the card scrolls near the viewport (a feed page must
// not fire a preview request per post up front), renders nothing
// until a real preview arrives, and renders nothing at all when
// the endpoint is missing or the page has no usable metadata --
// the caption link itself stays as written either way.

import { useEffect, useRef, useState } from "react";
import {
  fetchLinkPreview,
  firstUrlIn,
  type LinkPreview,
} from "../lib/link-preview";

export function LinkPreviewCard({ text }: { text: string }) {
  const url = firstUrlIn(text);
  const [preview, setPreview] = useState<LinkPreview | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const load = () => {
      void fetchLinkPreview(url).then((result) => {
        if (!cancelled) setPreview(result);
      });
    };
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      load();
      return () => {
        cancelled = true;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          load();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [url]);

  if (!url) return null;
  if (!preview) return <div ref={ref} aria-hidden="true" />;

  let host = preview.siteName;
  if (!host) {
    try {
      host = new URL(preview.url).hostname.replace(/^www\./, "");
    } catch {
      host = null;
    }
  }

  return (
    <div ref={ref}>
      <a
        href={preview.url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 flex min-h-11 overflow-hidden rounded-[14px] border border-vk-border transition-colors hover:bg-vk-highlight dark:border-vk-dark-border dark:hover:bg-vk-dark-alt"
      >
        {preview.image && (
          // Plain img: arbitrary external host, no optimizer in the
          // static export. referrerPolicy keeps the post URL private.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview.image}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-auto w-24 shrink-0 self-stretch object-cover sm:w-32"
            onError={(event) => {
              event.currentTarget.style.display = "none";
            }}
          />
        )}
        <span className="min-w-0 flex-1 px-3.5 py-3">
          {host && (
            <span className="block truncate text-[12px] font-semibold uppercase tracking-wide text-vk-text-alt2 dark:text-vk-dark-muted2">
              {host}
            </span>
          )}
          <span className="mt-0.5 line-clamp-2 block break-words text-[15px] font-semibold leading-snug text-vk-text dark:text-vk-dark-text">
            {preview.title}
          </span>
          {preview.description && (
            <span className="mt-1 line-clamp-2 block break-words text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              {preview.description}
            </span>
          )}
        </span>
      </a>
    </div>
  );
}
