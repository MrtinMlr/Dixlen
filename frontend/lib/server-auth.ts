import { cookies } from "next/headers";
import { IS_DEMO } from "./demo";

// Server-side session check for the login gate. The dixlen_token cookie
// is set by the login server action (httpOnly) and mirrored by the
// client login, so server components can see it — unlike the
// localStorage token. The token is validated against /me: a missing or
// stale cookie returns null, and callers redirect to /login. The stale
// cookie itself is left alone (it is inert once invalid, and the next
// login overwrites it); never redirect on presence alone, or a stale
// cookie would bounce between / and /login forever.
//
// DEMO MODE: no cookies, no API — the preview is always "signed in" as
// the demo user, so the gate returns the demo token without touching
// `cookies()` (a dynamic API the static export cannot use).
const API_BASE = process.env.DIXLEN_API_URL ?? "http://127.0.0.1:3001";

export async function validSessionToken(): Promise<string | null> {
  if (IS_DEMO) return "demo";
  const token = (await cookies()).get("dixlen_token")?.value;
  if (!token) return null;
  try {
    const res = await fetch(`${API_BASE}/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    return res.ok ? token : null;
  } catch {
    return null;
  }
}
