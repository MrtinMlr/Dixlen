// Link previews for posts (audit batch B): GET /link-preview?url=
// on the API (backend added in parallel). The server fetches the
// page and returns OpenGraph-ish fields; the client never fetches
// arbitrary URLs itself. Every failure mode -- endpoint missing
// (404), timeout, bad payload, no title -- resolves to null and the
// post simply renders without a preview card. Results (including
// misses) are cached per session so a feed scroll never refetches
// the same URL, and concurrent requests for one URL share a promise.

import { REAL_API_URL, fetchWithRealAuth, getRealToken } from "./real-api";

export interface LinkPreview {
  url: string;
  title: string;
  description: string | null;
  image: string | null;
  siteName: string | null;
}

const cache = new Map<string, Promise<LinkPreview | null>>();

/** First http(s) URL in a caption, trimmed of trailing punctuation. */
export function firstUrlIn(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  const cleaned = match[0].replace(/[),.!?;:]+$/, "");
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    // YouTube already renders as an embed; Dixlen's own links need
    // no preview card.
    const host = parsed.hostname.toLowerCase();
    if (
      host === "youtube.com" ||
      host.endsWith(".youtube.com") ||
      host === "youtu.be" ||
      host === "dixlen.com" ||
      host.endsWith(".dixlen.com") ||
      host === "mrtinmlr.github.io"
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalize(raw: unknown, fallbackUrl: string): LinkPreview | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const inner =
    row.preview && typeof row.preview === "object"
      ? (row.preview as Record<string, unknown>)
      : row;
  const title =
    typeof inner.title === "string" ? inner.title.trim() : "";
  if (!title) return null;
  const pick = (...keys: string[]): string | null => {
    for (const key of keys) {
      const value = inner[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return null;
  };
  const image = pick("image", "image_url", "og_image", "thumbnail");
  return {
    url: pick("url") ?? fallbackUrl,
    title,
    description: pick("description", "og_description"),
    // Only https images: a preview must never downgrade the page or
    // smuggle a data:/javascript: URL into an <img>.
    image: image && image.startsWith("https://") ? image : null,
    siteName: pick("site_name", "siteName", "provider"),
  };
}

export function fetchLinkPreview(
  url: string,
): Promise<LinkPreview | null> {
  const cached = cache.get(url);
  if (cached) return cached;
  const promise = (async (): Promise<LinkPreview | null> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8_000);
    try {
      const token = getRealToken();
      const res = await fetchWithRealAuth(
        `${REAL_API_URL}/link-preview?url=${encodeURIComponent(url)}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
        },
      );
      if (!res.ok) return null;
      return normalize(await res.json().catch(() => null), url);
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  })();
  cache.set(url, promise);
  return promise;
}
