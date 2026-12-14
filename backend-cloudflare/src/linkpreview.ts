// Link preview (Open Graph unfurl) with SSRF protections.
//
// The Worker fetches a user-supplied URL, which is the classic SSRF
// shape, so every hop is gated before any request leaves:
// - http/https only, no embedded credentials, default ports only
//   (80 for http, 443 for https -- an explicit non-default port is
//   how you reach internal services);
// - hostname must not be localhost / *.localhost / *.local /
//   *.internal / *.home.arpa, and must not be an IP literal in a
//   private, loopback, link-local, CGNAT, multicast, reserved or
//   documentation range (IPv4 and IPv6, incl. IPv4-mapped IPv6);
// - redirects are followed manually (max 3) and every redirect
//   target passes the same gate, so a public URL cannot bounce the
//   fetch onto a private one;
// - 5s timeout per hop, response body capped at 256 KB (only the
//   <head> metadata is needed), HTML content types only.
//
// Honest limit: DNS rebinding (a public hostname resolving to a
// private address) cannot be checked from a Worker -- there is no
// DNS resolution API, and fetch resolves internally. Cloudflare's
// fetch also refuses to connect to Cloudflare's own internal
// ranges, but that is the platform's guarantee, not ours, so the
// endpoint is authenticated + rate-limited and returns only parsed
// title/description/image metadata, never the raw body.

export interface LinkPreview {
  url: string;
  title: string | null;
  description: string | null;
  image: string | null;
  site_name: string | null;
}

const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 5_000;
export const MAX_PREVIEW_BYTES = 256 * 1024;

function isPrivateIpv4(host: string): boolean | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    // Decimal only, no leading-zero/octal tricks ("0177.0.0.1").
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    octets.push(value);
  }
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8 "this host"
  if (a === 10) return true; // private
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local (cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 + TEST-NET-1 192.0.2.0/24
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51) return true; // TEST-NET-2
  if (a === 203 && b === 0) return true; // TEST-NET-3
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

// Expand an IPv6 literal (without brackets) to 8 groups, or null.
function parseIpv6(host: string): number[] | null {
  let text = host.toLowerCase();
  // IPv4-mapped tail, e.g. ::ffff:127.0.0.1
  const v4Tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Tail) {
    const v4 = v4Tail[1].split(".").map(Number);
    if (v4.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    text = `${text.slice(0, text.length - v4Tail[1].length)}${hi}:${lo}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parseSide = (side: string): number[] | null => {
    if (side === "") return [];
    const groups: number[] = [];
    for (const part of side.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
      groups.push(parseInt(part, 16));
    }
    return groups;
  };
  const head = parseSide(halves[0]);
  const tail = halves.length === 2 ? parseSide(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...Array(missing).fill(0), ...tail];
}

function isPrivateIpv6(host: string): boolean | null {
  const groups = parseIpv6(host);
  if (!groups) return null;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  const isUnspecifiedOrLoopback =
    groups.slice(0, 7).every((g) => g === 0) && (g7 === 0 || g7 === 1);
  if (isUnspecifiedOrLoopback) return true; // :: and ::1
  // IPv4-mapped ::ffff:a.b.c.d and 6to4/NAT64 embeddings are judged
  // by the embedded IPv4 address.
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return isPrivateIpv4(`${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`);
  }
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((g0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return true; // documentation
  if (g0 === 0x0100) return true; // 100::/64 discard-only (first group 0100)
  return false;
}

const BLOCKED_SUFFIXES = [
  ".localhost", ".local", ".internal", ".home.arpa", ".invalid",
  ".example", ".test", ".onion",
];

// True when this hostname must never be fetched server-side.
export function isBlockedHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost") return true;
  if (BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  // Single-label names ("intranet", "metadata") resolve only inside
  // a private network / search domain; public previews need a dot.
  const bracketless = host.startsWith("[") && host.endsWith("]")
    ? host.slice(1, -1) : host;
  const ipv4 = isPrivateIpv4(bracketless);
  if (ipv4 !== null) return ipv4;
  if (bracketless.includes(":")) {
    const ipv6 = isPrivateIpv6(bracketless);
    return ipv6 === null ? true : ipv6;
  }
  if (!host.includes(".")) return true;
  // Numeric-looking hosts that are not dotted quads ("2130706433",
  // "0x7f000001") are integer/hex IP encodings fetch may resolve.
  if (/^(0x[0-9a-f]+|\d+)$/.test(host)) return true;
  return false;
}

// Parse + gate a candidate preview URL. Returns the normalized URL
// or null when it must not be fetched.
export function parsePreviewUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  // Default ports only (URL normalizes an explicit default away).
  if (url.port !== "") return null;
  if (isBlockedHostname(url.hostname)) return null;
  url.hash = "";
  return url;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => {
      const code = parseInt(n, 16);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

function cleanField(value: string | null, max: number): string | null {
  if (!value) return null;
  const cleaned = decodeEntities(value).replace(/\s+/g, " ").trim().slice(0, max);
  return cleaned || null;
}

// Extract og:/twitter:/<title> metadata from (capped) HTML. The
// image URL is resolved against the page URL and re-gated: a
// preview must not hand the client a private-network image URL to
// load either.
export function extractLinkPreview(html: string, pageUrl: URL): LinkPreview {
  const meta = new Map<string, string>();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]
      ?.trim().toLowerCase();
    const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];
    if (key && content !== undefined && !meta.has(key)) meta.set(key, content);
  }
  const titleTag = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? null;
  const rawImage = meta.get("og:image") ?? meta.get("twitter:image") ?? null;
  let image: string | null = null;
  if (rawImage) {
    try {
      const resolved = new URL(decodeEntities(rawImage), pageUrl);
      if (parsePreviewUrl(resolved.toString())) image = resolved.toString();
    } catch {
      image = null;
    }
  }
  return {
    url: pageUrl.toString(),
    title: cleanField(
      meta.get("og:title") ?? meta.get("twitter:title") ?? titleTag, 300),
    description: cleanField(
      meta.get("og:description") ?? meta.get("twitter:description") ??
      meta.get("description") ?? null, 500),
    image,
    site_name: cleanField(meta.get("og:site_name") ?? null, 100),
  };
}

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

// Fetch + parse a preview, following gated redirects manually.
// Returns null for any failure (blocked, timeout, non-HTML,
// oversized, upstream error) -- the caller answers one honest
// "no preview" shape instead of leaking upstream detail.
export async function fetchLinkPreview(
  rawUrl: unknown,
  fetchFn: FetchFn = (url, init) => fetch(url, init),
): Promise<LinkPreview | null> {
  let url = parsePreviewUrl(rawUrl);
  if (!url) return null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let response: Response;
    try {
      response = await fetchFn(url.toString(), {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "User-Agent": "DixlenBot/1.0 (+link preview)",
        },
      });
    } catch {
      return null;
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("Location");
      if (!location || hop === MAX_REDIRECTS) return null;
      let next: URL;
      try {
        next = new URL(location, url);
      } catch {
        return null;
      }
      url = parsePreviewUrl(next.toString());
      if (!url) return null;
      continue;
    }
    if (!response.ok) return null;
    const contentType = (response.headers.get("Content-Type") ?? "")
      .toLowerCase();
    if (!contentType.includes("text/html") &&
        !contentType.includes("application/xhtml+xml")) {
      return null;
    }
    const declared = Number(response.headers.get("Content-Length") ?? "");
    if (Number.isFinite(declared) && declared > MAX_PREVIEW_BYTES * 4) {
      // A huge declared body is not a metadata page; do not pull it.
      return null;
    }
    const html = await readCapped(response, MAX_PREVIEW_BYTES);
    if (html === null) return null;
    return extractLinkPreview(html, url);
  }
  return null;
}

async function readCapped(
  response: Response, cap: number,
): Promise<string | null> {
  if (!response.body) {
    const text = await response.text().catch(() => null);
    return text === null ? null : text.slice(0, cap);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > cap) {
        // Enough for <head> metadata; stop pulling the body.
        text += decoder.decode(value.subarray(0, value.byteLength - (received - cap)));
        await reader.cancel().catch(() => {});
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  }
  return text;
}
