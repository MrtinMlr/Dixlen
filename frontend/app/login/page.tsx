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
  const totpCode = String(formData.get("totp_code") ?? "").replace(/\s+/g, "");
  const challengeToken = String(formData.get("challenge_token") ?? "");
  const next = safeNext(String(formData.get("next") ?? ""));
  if (!challengeToken && (!login || !password)) {
    return { error: "Enter your username or email and password." };
  }
  let res: Response;
  try {
    res = challengeToken
      ? await fetch(`${API_BASE}/auth/login/totp`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            challenge_token: challengeToken,
            code: totpCode,
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        })
      : await fetch(`${API_BASE}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ login, password }),
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        });
  } catch {
    return { error: "Could not reach the server. Try again." };
  }
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    refresh_token?: string;
    expires_in?: number;
    requires_totp?: boolean;
    challenge_token?: string;
  };
  if (data.requires_totp && data.challenge_token) {
    return {
      error:
        "This account uses two-factor authentication. Enter the 6-digit code from your authenticator app.",
      needTotp: true,
      challengeToken: data.challenge_token,
    };
  }
  if (!res.ok || !data.token) {
    if (challengeToken) {
      return {
        error:
          "That two-factor code did not work. Wait for the next code in your authenticator app and try again.",
        needTotp: true,
        challengeToken,
      };
    }
    // Generic on purpose: never reveal whether the account exists.
    return {
      error:
        res.status === 429
          ? "Too many attempts. Wait a few minutes, then try again."
          : "That username and password do not match. Check for typos and Caps Lock, or use Forgot password with your recovery code.",
    };
  }
  const cookieStore = await cookies();
  cookieStore.set("dixlen_token", data.token, {
    httpOnly: true,
    path: "/",
    maxAge: data.expires_in ?? 900,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  if (data.refresh_token) {
    cookieStore.set("dixlen_refresh_token", data.refresh_token, {
      httpOnly: true,
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
  }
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
