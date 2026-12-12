// Real publishing + profile client for the Cloudflare test backend
// (posts, media upload, profile edit). Sibling of lib/real-api.ts,
// which owns auth + messages; this file only adds the publishing
// surface so the two can evolve without stepping on each other.
// Same Bearer-token session, same base URL.
//
// Media note: uploads currently land in the backend's D1 fallback
// store (R2 is not enabled on the account yet) behind the exact
// same API. Video seeking is limited until R2 is on; nothing in
// this client changes when it is.

import {
  REAL_API_URL,
  REAL_USER_KEY,
  RealApiError,
  getAuthMode,
  getRealToken,
  getStoredRealUser,
  type RealUser,
} from "./real-api";

/** The backend user with the profile fields real-api's type predates. */
export interface RealProfile extends RealUser {
  bio: string;
  avatar_url: string | null;
  avatar_key?: string | null;
  is_bot?: boolean;
}

export type RealPostKind = "post" | "reel" | "story";

export interface RealPost {
  id: string;
  kind: RealPostKind;
  caption: string;
  media_key: string | null;
  media_url: string | null;
  media_type: string | null;
  created_at: number;
  author: {
    id: string;
    username: string;
    display_name: string;
    bio?: string;
    avatar_url: string | null;
    is_bot?: boolean;
  };
}

export interface UploadedMedia {
  key: string;
  url: string;
  size: number;
  content_type: string;
  name: string | null;
}

export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
export const MAX_CAPTION_CHARS = 2200;
export const MAX_BIO_CHARS = 280;

/** True when a real session is stored AND real mode is active. */
export function hasActiveRealSession(): boolean {
  return Boolean(getRealToken()) && getAuthMode() !== "demo";
}

/** Stored real user merged with any profile fields saved alongside it. */
export function getStoredRealProfile(): RealProfile | null {
  const base = getStoredRealUser();
  if (!base) return null;
  const extra = base as Partial<RealProfile>;
  return {
    ...base,
    bio: typeof extra.bio === "string" ? extra.bio : "",
    avatar_url:
      typeof extra.avatar_url === "string" ? extra.avatar_url : null,
  };
}

/**
 * Merge profile fields into the stored real user so a reload keeps
 * the new name/bio/avatar, and notify listeners in this tab.
 */
export function updateStoredRealUser(patch: Partial<RealProfile>): void {
  try {
    const raw = localStorage.getItem(REAL_USER_KEY);
    if (!raw) return;
    const current = JSON.parse(raw) as Record<string, unknown>;
    localStorage.setItem(REAL_USER_KEY, JSON.stringify({ ...current, ...patch }));
    window.dispatchEvent(new CustomEvent("dixlen:real-user", { detail: patch }));
  } catch {
    /* storage unavailable; the server copy is still saved */
  }
}

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getRealToken();
  return {
    ...extra,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function parseError(res: Response): Promise<RealApiError> {
  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  };
  return new RealApiError(
    data.error?.message ?? `Request failed (${res.status})`,
    res.status,
    data.error?.code ?? "",
  );
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${REAL_API_URL}${path}`, {
      method: options.method ?? "GET",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new RealApiError(
      "Could not reach the Dixlen server. Check your connection and try again.",
      0,
      "network",
    );
  }
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as T;
}

/**
 * Raw-body upload with progress (XHR, because fetch cannot report
 * upload progress and a 25 MB video on a slow connection needs a
 * moving bar, not a spinner).
 */
function uploadRaw<T>(
  path: string,
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${REAL_API_URL}${path}`);
    const token = getRealToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader(
      "Content-Type",
      file.type || "application/octet-stream",
    );
    try {
      xhr.setRequestHeader("X-Filename", encodeURIComponent(file.name));
    } catch {
      /* filename is decoration; never block the upload on it */
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(event.loaded / event.total);
      }
    };
    xhr.onload = () => {
      let data: { error?: { code?: string; message?: string } } & T;
      try {
        data = JSON.parse(xhr.responseText) as typeof data;
      } catch {
        data = {} as typeof data;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
      } else {
        reject(
          new RealApiError(
            data.error?.message ?? `Upload failed (${xhr.status})`,
            xhr.status,
            data.error?.code ?? "",
          ),
        );
      }
    };
    xhr.onerror = () =>
      reject(
        new RealApiError(
          "Could not reach the Dixlen server. Check your connection and try again.",
          0,
          "network",
        ),
      );
    xhr.send(file);
  });
}

export function uploadMedia(
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<UploadedMedia> {
  return uploadRaw<UploadedMedia>("/media", file, onProgress);
}

export async function createRealPost(input: {
  kind: RealPostKind;
  caption?: string;
  mediaKey?: string;
  mediaType?: string;
}): Promise<RealPost> {
  const res = await request<{ post: RealPost }>("/posts", {
    method: "POST",
    body: {
      kind: input.kind,
      ...(input.caption?.trim() ? { caption: input.caption.trim() } : {}),
      ...(input.mediaKey ? { media_key: input.mediaKey } : {}),
      ...(input.mediaType ? { media_type: input.mediaType } : {}),
    },
  });
  try {
    window.dispatchEvent(
      new CustomEvent("dixlen:post-published", { detail: res.post }),
    );
  } catch {
    /* non-browser context */
  }
  return res.post;
}

export async function listRealPosts(
  options: { kind?: RealPostKind; limit?: number } = {},
): Promise<RealPost[]> {
  const params = new URLSearchParams();
  if (options.kind) params.set("kind", options.kind);
  params.set("limit", String(options.limit ?? 60));
  const res = await request<{ posts: RealPost[] }>(`/posts?${params}`);
  return res.posts;
}

export async function listUserPosts(
  username: string,
  options: { kind?: RealPostKind; limit?: number } = {},
): Promise<RealPost[]> {
  const params = new URLSearchParams();
  if (options.kind) params.set("kind", options.kind);
  params.set("limit", String(options.limit ?? 60));
  const res = await request<{ posts: RealPost[] }>(
    `/users/${encodeURIComponent(username.toLowerCase())}/posts?${params}`,
  );
  return res.posts;
}

export async function deleteRealPost(id: string): Promise<void> {
  await request(`/posts/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function getPublicProfile(username: string): Promise<RealProfile> {
  const res = await request<{ user: RealProfile }>(
    `/users/${encodeURIComponent(username.toLowerCase())}`,
  );
  return res.user;
}

export async function patchMe(input: {
  display_name?: string;
  bio?: string;
}): Promise<RealProfile> {
  const res = await request<{ user: RealProfile }>("/me", {
    method: "PATCH",
    body: input,
  });
  updateStoredRealUser({
    display_name: res.user.display_name,
    bio: res.user.bio ?? "",
    avatar_url: res.user.avatar_url ?? null,
  });
  return res.user;
}

export async function uploadAvatar(
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<{ avatar_url: string; user: RealProfile }> {
  const res = await uploadRaw<{ avatar_url: string; user: RealProfile }>(
    "/me/avatar",
    file,
    onProgress,
  );
  updateStoredRealUser({
    display_name: res.user.display_name,
    bio: res.user.bio ?? "",
    avatar_url: res.avatar_url,
  });
  return res;
}

export function isVideoPost(post: RealPost): boolean {
  return Boolean(post.media_type?.startsWith("video/"));
}

export function formatPostDate(createdAt: number): string {
  const date = new Date(createdAt);
  const diffMs = Date.now() - createdAt;
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
}
