import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LandingShell } from "../../components/LandingShell";
import {
  RegisterForm,
  type AuthActionState,
} from "../../components/AuthForms";
import { validSessionToken } from "../../lib/server-auth";

// Register page: same shell and artwork as the login page, same
// dual path (client register → localStorage → /feed, or no-JS server
// action → httpOnly cookie → /feed).
export const instant = false;

const API_BASE = process.env.DIXLEN_API_URL ?? "http://127.0.0.1:3001";

async function registerAction(
  _prev: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  "use server";
  const email = String(formData.get("email") ?? "").trim();
  const username = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const passwordRepeat = String(formData.get("password-repeat") ?? "");
  const ageConfirmed = formData.get("age_confirmed") === "true";
  if (!ageConfirmed) {
    return {
      error:
        "Confirm you are 13 or older and agree to the Terms and Privacy policy to create an account.",
    };
  }
  if (!email || !username || !password) {
    return { error: "Fill in every field." };
  }
  if (password.length < 8) {
    return { error: "Password must be at least 8 characters." };
  }
  if (password !== passwordRepeat) {
    return { error: "Passwords do not match." };
  }
  try {
    const reg = await fetch(`${API_BASE}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, email, password, age_confirmed: true }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const regData = reg.ok
      ? ((await reg.json().catch(() => ({}))) as { recovery_code?: string })
      : {};
    if (!reg.ok) {
      // Generic on purpose: never reveal which detail is taken.
      return {
        error:
          reg.status === 429
            ? "Too many attempts. Wait a few minutes, then try again."
            : "We could not create an account with those details. If you already have an account, log in instead. Otherwise check the fields and try a different username.",
      };
    }
    // Register returns no token — sign in right away.
    const loginRes = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login: username, password }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!loginRes.ok) {
      return { error: "Account created. Please sign in." };
    }
    const data = (await loginRes.json()) as {
      token: string;
      refresh_token?: string;
      expires_in?: number;
    };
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
    // Show the one-time recovery code instead of redirecting past it.
    if (regData.recovery_code) {
      return { error: "", recoveryCode: regData.recovery_code };
    }
  } catch {
    return { error: "Could not reach the server. Try again." };
  }
  redirect("/onboarding");
}

export default async function RegisterPage() {
  // A valid session skips the form. A stale cookie does NOT redirect —
  // the form renders so the user can create a new account.
  const token = await validSessionToken();
  if (token) redirect("/");
  return (
    <LandingShell active="register">
      <RegisterForm action={registerAction} />
    </LandingShell>
  );
}
