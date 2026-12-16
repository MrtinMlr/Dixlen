// Highlights client (Martin, 2026-12-12): saved own stories as
// titled profile collections, Instagram model. Backend contract
// (backend-cloudflare, migration 0014):
//   GET    /users/:username/highlights   public, items included
//   POST   /highlights {title, post_id}  create + save a story
//   POST   /highlights/:id/items {post_id}
//   PATCH  /highlights/:id {title?, cover_post_id?}
//   DELETE /highlights/:id/items/:postId
//   DELETE /highlights/:id
// Expiry: a story saved before its 24h deadline is exempt from the
// backend hard-delete purge and stays viewable through the
// highlight after it expires everywhere else. Saving after expiry
// is rejected (410 story_expired) -- there is no archive.

import type { RealPost } from "./posts-api";
import { REAL_API_URL, RealApiError, fetchWithRealAuth, getRealToken } from "./real-api";

export interface Highlight {
  id: string;
  user_id: string;
  title: string;
  cover_post_id: string | null;
  cover: RealPost | null;
  cover_url: string | null;
  item_count: number;
  /** Story posts in added order, expired ones included. */
  items: RealPost[];
  created_at: number;
}

export const MAX_HIGHLIGHT_TITLE = 50;

/** Profile rows listen for this to refetch after any mutation. */
export function announceHighlightsChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent("dixlen:highlights-changed"));
  } catch {
    /* non-browser context */
  }
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15_000);
  let res: Response;
  try {
    res = await fetchWithRealAuth(`${REAL_API_URL}${path}`, {
      method: options.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        ...(getRealToken()
          ? { Authorization: `Bearer ${getRealToken()}` }
          : {}),
      },
      body:
        options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "AbortError";
    throw new RealApiError(
      timedOut
        ? "The Dixlen server took too long to answer. Try again."
        : "Could not reach the Dixlen server. Check your connection and try again.",
      0,
      timedOut ? "timeout" : "network",
    );
  } finally {
    window.clearTimeout(timer);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let message = "";
    let code = "";
    try {
      const data = JSON.parse(text) as {
        error?: { code?: string; message?: string } | string;
      };
      if (typeof data.error === "string") message = data.error;
      else {
        message = data.error?.message ?? "";
        code = data.error?.code ?? "";
      }
    } catch {
      message = text.trim().slice(0, 300);
    }
    throw new RealApiError(
      message || `Request failed (${res.status})`,
      res.status,
      code,
    );
  }
  return (await res.json()) as T;
}

function normalize(raw: Partial<Highlight> | null | undefined): Highlight | null {
  if (!raw?.id) return null;
  const items = Array.isArray(raw.items) ? raw.items : [];
  return {
    id: raw.id,
    user_id: raw.user_id ?? "",
    title: raw.title ?? "Highlights",
    cover_post_id: raw.cover_post_id ?? null,
    cover: raw.cover ?? items[0] ?? null,
    cover_url: raw.cover_url ?? raw.cover?.media_url ?? items[0]?.media_url ?? null,
    item_count: raw.item_count ?? items.length,
    items,
    created_at: raw.created_at ?? 0,
  };
}

export async function listHighlights(username: string): Promise<Highlight[]> {
  const res = await request<{ highlights?: Partial<Highlight>[] }>(
    `/users/${encodeURIComponent(username.trim().toLowerCase())}/highlights`,
  );
  return (Array.isArray(res.highlights) ? res.highlights : [])
    .map(normalize)
    .filter((h): h is Highlight => h !== null);
}

export async function createHighlight(
  title: string,
  postId: string,
): Promise<Highlight> {
  const res = await request<{ highlight: Partial<Highlight> }>("/highlights", {
    method: "POST",
    body: { title: title.trim(), post_id: postId },
  });
  announceHighlightsChanged();
  const highlight = normalize(res.highlight);
  if (!highlight) throw new RealApiError("Highlight was not created.", 0, "bad_response");
  return highlight;
}

export async function addToHighlight(
  highlightId: string,
  postId: string,
): Promise<{ added: boolean; highlight: Highlight | null }> {
  const res = await request<{
    added?: boolean;
    highlight?: Partial<Highlight>;
  }>(`/highlights/${encodeURIComponent(highlightId)}/items`, {
    method: "POST",
    body: { post_id: postId },
  });
  announceHighlightsChanged();
  return { added: Boolean(res.added), highlight: normalize(res.highlight) };
}

export async function renameHighlight(
  highlightId: string,
  title: string,
): Promise<Highlight | null> {
  const res = await request<{ highlight?: Partial<Highlight> }>(
    `/highlights/${encodeURIComponent(highlightId)}`,
    { method: "PATCH", body: { title: title.trim() } },
  );
  announceHighlightsChanged();
  return normalize(res.highlight);
}

export async function removeHighlightItem(
  highlightId: string,
  postId: string,
): Promise<Highlight | null> {
  const res = await request<{ highlight?: Partial<Highlight> }>(
    `/highlights/${encodeURIComponent(highlightId)}/items/${encodeURIComponent(postId)}`,
    { method: "DELETE" },
  );
  announceHighlightsChanged();
  return normalize(res.highlight);
}

export async function deleteHighlight(highlightId: string): Promise<void> {
  await request(`/highlights/${encodeURIComponent(highlightId)}`, {
    method: "DELETE",
  });
  announceHighlightsChanged();
}
