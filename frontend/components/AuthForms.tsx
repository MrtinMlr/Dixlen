"use client";

// Auth screens (Martin, 2026-12-12): Instagram-style landing —
// centered Dixlen wordmark, tagline, one primary Log in button and a
// Create account link. There is NO demo account entry any more
// ("Enter as Marina" is removed entirely); Log in reveals the real
// sign-in form and Create account goes to the real register form.
// Signed-out always lands here; a stored real session skips straight
// into the app.

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useActionState,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { ApiError } from "../lib/api";
import { assetUrl } from "../lib/asset";
import { useAuth } from "../lib/auth";
import { RealApiError } from "../lib/real-api";
import { FloatField } from "./FloatField";

export type AuthActionState = { error: string } | null;
export type AuthAction = (
  state: AuthActionState,
  formData: FormData,
) => Promise<AuthActionState>;

function ErrorBox({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40"
    >
      {message}
    </p>
  );
}

const SUBMIT_CLS = "dx-btn dx-btn-primary min-h-12 w-full text-[15px]";

function safeNextPath(raw: string | null | undefined, fallback = "/"): string {
  return raw && raw.startsWith("/") && !raw.startsWith("//") ? raw : fallback;
}

/** Centered wordmark + tagline, the top of the IG-style landing. */
function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="text-center">
      <img
        src={assetUrl("/vk/logo.png")}
        alt=""
        aria-hidden="true"
        className={`mx-auto object-contain ${compact ? "h-14 w-14" : "h-24 w-24"}`}
      />
      <h1
        className={`font-bold tracking-tight text-vk-text dark:text-vk-dark-text ${
          compact ? "mt-2 text-3xl" : "mt-3 text-[44px] leading-none"
        }`}
      >
        Dixlen
      </h1>
      {!compact && (
        <p className="mx-auto mt-3 max-w-xs text-[15px] leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          A place for the people you actually like talking to.
        </p>
      )}
    </div>
  );
}

function LegalLine() {
  return (
    <p className="text-center text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
      By creating an account you agree to the{" "}
      <Link href="/terms" className="font-semibold text-vk-violet hover:underline">
        Terms
      </Link>{" "}
      and{" "}
      <Link href="/privacy" className="font-semibold text-vk-violet hover:underline">
        Privacy policy
      </Link>
      .
    </p>
  );
}

// --- Real account form ------------------------------------------------
// Real username + password accounts on the backend. Used by the
// static-export login/register pages (the live site) in both modes.

export function RealAccountForm({
  initialMode = "login",
  next,
}: {
  initialMode?: "login" | "register";
  next?: string;
}) {
  const { loginReal, registerReal } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const destination = safeNextPath(next);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    const username = String(fd.get("real-username") ?? "")
      .trim()
      .replace(/^@/, "");
    const password = String(fd.get("real-password") ?? "");
    setError("");
    if (!/^[a-z0-9_]{3,24}$/.test(username.toLowerCase())) {
      setError("Username must be 3 to 24 characters: letters, numbers and underscores.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "register") await registerReal(username, password);
      else await loginReal(username, password);
      router.replace(destination);
    } catch (err) {
      setError(
        err instanceof RealApiError
          ? err.message
          : "Could not reach the server. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      <FloatField
        id="real-username"
        name="real-username"
        label="Username"
        type="text"
        autoComplete="username"
        required
        maxLength={24}
        minLength={3}
        hint={mode === "register" ? "3 to 24 characters. Letters, numbers and underscores. This is your @handle." : undefined}
      />
      <FloatField
        id="real-password"
        name="real-password"
        label="Password"
        type="password"
        autoComplete={mode === "register" ? "new-password" : "current-password"}
        required
        minLength={8}
        hint={mode === "register" ? "At least 8 characters." : undefined}
      />
      {error && <ErrorBox message={error} />}
      {mode === "register" && <LegalLine />}
      <button type="submit" disabled={busy} className={SUBMIT_CLS}>
        {busy
          ? mode === "register"
            ? "Creating your account…"
            : "Logging in…"
          : mode === "register"
            ? "Create account"
            : "Log in"}
      </button>
      <p className="text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        {mode === "login" ? (
          <>
            New to Dixlen?{" "}
            <Link href="/register" className="font-semibold text-vk-violet hover:underline">
              Create account
            </Link>
          </>
        ) : (
          <>
            Already have an account?{" "}
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError("");
              }}
              className="font-semibold text-vk-violet hover:underline"
            >
              Log in
            </button>
          </>
        )}
      </p>
    </form>
  );
}

// --- Landing (static-export login page) -------------------------------

export function DemoSignInForm({ next }: { next?: string }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [showForm, setShowForm] = useState(false);
  const destination = safeNextPath(next ?? searchParams.get("next"));

  useEffect(() => {
    if (!loading && user) router.replace(destination);
  }, [loading, user, router, destination]);

  if (!showForm) {
    return (
      <div className="dx-fade-in">
        <Wordmark />
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className={`${SUBMIT_CLS} mt-10`}
        >
          Log in
        </button>
        <Link
          href="/register"
          className="mt-3 flex min-h-12 w-full items-center justify-center rounded-full text-[15px] font-semibold text-vk-violet transition-colors hover:bg-vk-violet-soft dark:hover:bg-vk-dark-alt"
        >
          Create account
        </Link>
      </div>
    );
  }

  return (
    <div className="dx-fade-in">
      <Wordmark compact />
      <div className="mt-8">
        <RealAccountForm initialMode="login" next={destination} />
      </div>
    </div>
  );
}

// --- Register (static-export page) ------------------------------------

export function DemoRegisterForm() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) router.replace("/");
  }, [loading, user, router]);

  return (
    <div className="dx-fade-in">
      <Wordmark compact />
      <p className="mt-3 text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Create your account and claim your @handle.
      </p>
      <div className="mt-8">
        <RealAccountForm initialMode="register" next="/" />
      </div>
    </div>
  );
}

// --- Normal-build sign in / register ----------------------------------
// Same landing; Log in reveals the email form. With JS the submit
// handler signs in through the API client; without JS the form posts
// to the server action (httpOnly cookie + redirect).

function SignInFields() {
  return (
    <>
      <FloatField
        id="login"
        name="login"
        label="Username or email"
        type="text"
        autoComplete="username"
        required
      />
      <FloatField
        id="password"
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        required
      />
    </>
  );
}

function RegisterFields() {
  return (
    <>
      <FloatField id="email" name="email" label="Email" type="email" autoComplete="email" required />
      <FloatField
        id="username"
        name="username"
        label="Username"
        type="text"
        autoComplete="username"
        required
        maxLength={30}
        minLength={3}
        hint="3 to 30 characters, starting with a letter. Letters, numbers and underscores."
      />
      <FloatField
        id="password"
        name="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        hint="At least 8 characters."
      />
      <FloatField
        id="password-repeat"
        name="password-repeat"
        label="Repeat password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
      />
    </>
  );
}

export function SignInForm({ action, next }: { action: AuthAction; next?: string }) {
  const { login, user, loading } = useAuth();
  const router = useRouter();
  const [serverState, formAction] = useActionState(action, null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const destination = safeNextPath(next);

  useEffect(() => {
    if (!loading && user) router.replace(destination);
  }, [loading, user, router, destination]);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    const loginName = String(fd.get("login") ?? "").trim();
    const password = String(fd.get("password") ?? "");
    setError("");
    setBusy(true);
    try {
      await login(loginName, password);
      window.location.href = destination;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Incorrect username, email or password. Check them and try again.");
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Could not reach the server. Check your connection and try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  if (!showForm && !serverState?.error) {
    return (
      <div className="dx-fade-in">
        <Wordmark />
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className={`${SUBMIT_CLS} mt-10`}
        >
          Log in
        </button>
        <Link
          href="/register"
          className="mt-3 flex min-h-12 w-full items-center justify-center rounded-full text-[15px] font-semibold text-vk-violet transition-colors hover:bg-vk-violet-soft dark:hover:bg-vk-dark-alt"
        >
          Create account
        </Link>
      </div>
    );
  }

  return (
    <div className="dx-fade-in">
      <Wordmark compact />
      <form
        action={formAction}
        onSubmit={(e) => void submit(e)}
        className="mt-8 space-y-4"
      >
        <input type="hidden" name="next" value={next ?? ""} />
        <SignInFields />
        {(error || serverState?.error) && (
          <ErrorBox message={error || serverState?.error || ""} />
        )}
        <button type="submit" disabled={busy} className={SUBMIT_CLS}>
          {busy ? "Logging in…" : "Log in"}
        </button>
        <p className="text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          New to Dixlen?{" "}
          <Link href="/register" className="font-semibold text-vk-violet hover:underline">
            Create account
          </Link>
        </p>
      </form>
    </div>
  );
}

export function RegisterForm({ action }: { action: AuthAction }) {
  const { register, user, loading } = useAuth();
  const router = useRouter();
  const [serverState, formAction] = useActionState(action, null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && user) router.replace("/");
  }, [loading, user, router]);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email") ?? "").trim();
    const username = String(fd.get("username") ?? "").trim();
    const password = String(fd.get("password") ?? "");
    const passwordRepeat = String(fd.get("password-repeat") ?? "");
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== passwordRepeat) {
      setError("Passwords do not match. Type the same password twice.");
      return;
    }
    setBusy(true);
    try {
      await register(username, email, password);
      router.push("/");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError("That username or email is already taken. Try another one.");
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Could not create your account. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dx-fade-in">
      <Wordmark compact />
      <p className="mt-3 text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Create your account and claim your @handle.
      </p>
      <form
        action={formAction}
        onSubmit={(e) => void submit(e)}
        className="mt-8 space-y-4"
      >
        <RegisterFields />
        {(error || serverState?.error) && (
          <ErrorBox message={error || serverState?.error || ""} />
        )}
        <LegalLine />
        <button type="submit" disabled={busy} className={SUBMIT_CLS}>
          {busy ? "Creating your account…" : "Create account"}
        </button>
        <p className="text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-vk-violet hover:underline">
            Log in
          </Link>
        </p>
      </form>
    </div>
  );
}
