import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LandingShell } from "../../components/LandingShell";
import {
  SignInForm,
  type AuthActionState,
} from "../../components/AuthForms";
import { validSessionToken } from "../../lib/server-auth";

// The login page — the site entry point (Martin, 2026-12-01). Guests
// landing anywhere in the app are sent here; after login they go to /
// (or to ?next= when it was given). Signed-in visitors skip straight to
// the feed. The form is server-rendered and works without JS: the email
// fields sit in a native <details> and the form posts to the server
// action below, which calls the API, sets the httpOnly cookie and
// redirects. With JS, the client flow takes over instead (fetch login →
// localStorage token → full reload to / or ?next=).
export const instant = false;

const API_BASE = process.env.DIXLEN_API_URL ?? "http://127.0.0.1:3001";

function safeNext(raw: string | null | undefined): string {
  if (!raw) return "/";
  const next = raw.trim();
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

async function signInAction(
  _prev: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  "use server";
  const login = String(formData.get("login") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = safeNext(String(formData.get("next") ?? ""));
  if (!login || !password) {
    return { error: "Enter your username or email and password." };
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login, password }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return { error: "Could not reach the server. Try again." };
  }
  if (!res.ok) {
    // Generic on purpose: never reveal whether the account exists.
    return {
      error:
        res.status === 429
          ? "Too many attempts. Wait a few minutes, then try again."
          : "That username and password do not match. Check for typos and Caps Lock, or use Forgot password with your recovery code.",
    };
  }
  const data = (await res.json()) as { token: string };
  (await cookies()).set("dixlen_token", data.token, {
    httpOnly: true,
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    sameSite: "lax",
  });
  redirect(next);
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next: nextParam } = await searchParams;
  const next = safeNext(Array.isArray(nextParam) ? nextParam[0] : nextParam);
  // A valid session skips the form entirely. A stale cookie does NOT
  // redirect — the form renders so the user can sign in again.
  const token = await validSessionToken();
  if (token) redirect(next);
  return (
    <LandingShell active="login">
      <SignInForm action={signInAction} next={next} />
    </LandingShell>
  );
}
