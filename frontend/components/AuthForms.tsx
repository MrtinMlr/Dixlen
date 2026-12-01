"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ApiError } from "../lib/api";
import { LAST_AUTH_KEY, useAuth } from "../lib/auth";
import { FloatField } from "./FloatField";

export type AuthActionState = { error: string } | null;
export type AuthAction = (
  state: AuthActionState,
  formData: FormData,
) => Promise<AuthActionState>;

type LastAuth = "email" | "google" | "apple" | null;

function useLastAuth(): LastAuth {
  const [method, setMethod] = useState<LastAuth>(null);
  useEffect(() => {
    try {
      const v = localStorage.getItem(LAST_AUTH_KEY);
      if (v === "email" || v === "google" || v === "apple") setMethod(v);
    } catch {
      /* no stored method */
    }
  }, []);
  return method;
}

function LastUsedBadge() {
  return (
    <span className="ml-auto rounded-full bg-vk-highlight px-2 py-0.5 text-[11px] font-semibold text-vk-text-alt dark:bg-vk-dark-alt">
      Last used
    </span>
  );
}

// Google and Apple are the primary buttons, but neither is wired to real
// OAuth yet — clicking one says so honestly instead of failing silently.
// (The single allowed "not connected yet" exception.)
export function ProviderButtons() {
  const [note, setNote] = useState<string | null>(null);
  const last = useLastAuth();

  const pick = (method: "google" | "apple") => {
    const label = method === "google" ? "Google" : "Apple";
    setNote(`${label} sign-in isn't connected yet — use email for now.`);
  };

  return (
    <div>
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => pick("google")}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-[10px] border border-vk-border bg-white text-sm font-semibold text-vk-text transition-colors hover:bg-vk-highlight dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
        >
          <span aria-hidden="true" className="text-base font-black text-[#4285F4]">
            G
          </span>
          Continue with Google
          {last === "google" && <LastUsedBadge />}
        </button>
        <button
          type="button"
          onClick={() => pick("apple")}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-vk-text text-sm font-semibold text-white transition-colors hover:opacity-90 dark:bg-white dark:text-vk-text"
        >
          <svg
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
            className="h-4 w-4"
          >
            <path d="M16.7 12.9c0-2.4 2-3.6 2.1-3.7-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.9-1.6 0-3.1 1-4 2.4-1.7 2.9-.4 7.3 1.2 9.7.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.1-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8-.1 0-2.6-1-2.7-3.7zM14.5 5.6c.7-.8 1.1-1.9 1-3-1 0-2.1.6-2.8 1.4-.6.7-1.2 1.9-1 3 1.1.1 2.1-.6 2.8-1.4z" />
          </svg>
          Continue with Apple
          {last === "apple" && <LastUsedBadge />}
        </button>
      </div>
      {note && (
        <p role="status" className="mt-3 text-sm font-medium text-vk-text-alt">
          {note}
        </p>
      )}
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40"
    >
      {message}
    </p>
  );
}

const DIVIDER = (
  <div className="my-6 flex items-center gap-3" aria-hidden="true">
    <span className="h-px flex-1 bg-vk-divider dark:bg-vk-dark-border" />
    <span className="text-xs font-medium text-vk-text-alt2">or</span>
    <span className="h-px flex-1 bg-vk-divider dark:bg-vk-dark-border" />
  </div>
);

// The email form lives in a native <details>: it opens without JS, so the
// no-JS server-action path can actually be reached on a slow connection.
// Inputs are uncontrolled with `name`s for the same reason.
function EmailDetails({
  summary,
  children,
  defaultOpen,
}: {
  summary: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (defaultOpen && ref.current) ref.current.open = true;
  }, [defaultOpen]);
  return (
    <details ref={ref} className="group">
      <summary className="flex h-12 w-full cursor-pointer list-none items-center justify-center gap-2 rounded-[10px] border border-vk-border bg-white text-sm font-semibold text-vk-text transition-colors hover:bg-vk-highlight marker:hidden dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text dark:hover:bg-vk-dark-alt [&::-webkit-details-marker]:hidden">
        {summary}
      </summary>
      <div className="pt-4">{children}</div>
    </details>
  );
}

// --- Sign in ----------------------------------------------------------
// Dual path: with JS, the submit handler signs in through the API
// client (localStorage token, instant redirect). Without JS, the form
// posts to the server action (form action), which sets the httpOnly
// cookie and redirects — the form works before hydration.
export function SignInForm({
  action,
  next,
}: {
  action: AuthAction;
  next?: string;
}) {
  const { login, user, loading } = useAuth();
  const router = useRouter();
  const last = useLastAuth();
  const [serverState, formAction] = useActionState(action, null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const safeNext =
    next && next.startsWith("/") && !next.startsWith("//") ? next : "/";

  useEffect(() => {
    if (!loading && user) router.replace(safeNext);
  }, [loading, user, router, safeNext]);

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
      // Full reload (not a client-side push): the session cookie and the
      // fresh server state must be in place before the feed renders.
      window.location.href = safeNext;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Incorrect email/username or password.");
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(
          "Could not reach the server. Check your connection and try again.",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  // Fill the form with a test account (password secret123). Fills only —
  // never submits.
  const quickFill = (username: string) => {
    const form = formRef.current;
    if (!form) return;
    const loginInput = form.querySelector<HTMLInputElement>(
      'input[name="login"]',
    );
    const passwordInput = form.querySelector<HTMLInputElement>(
      'input[name="password"]',
    );
    if (loginInput) loginInput.value = username;
    if (passwordInput) passwordInput.value = "secret123";
    setError("");
    loginInput?.focus();
  };

  return (
    <div>
      <h1 className="text-[26px] font-semibold text-vk-text dark:text-vk-dark-text">
        Sign in to Dixlen
      </h1>
      <p className="mt-1.5 text-sm font-medium leading-6 text-vk-text-alt">
        Profiles, a feed, groups, and messages. Pick up where you left off.
      </p>

      <div className="mt-6">
        <ProviderButtons />
      </div>

      {DIVIDER}

      <EmailDetails
        defaultOpen={last === "email"}
        summary={
          <>
            Continue with email
            {last === "email" && <LastUsedBadge />}
          </>
        }
      >
        <form
          ref={formRef}
          action={formAction}
          onSubmit={(e) => void submit(e)}
          className="space-y-4"
        >
          <input type="hidden" name="next" value={next ?? ""} />
          <FloatField
            id="login"
            name="login"
            label="Username or Email"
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
          {(error || serverState?.error) && (
            <ErrorBox message={error || serverState?.error || ""} />
          )}
          <button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-[10px] bg-vk-violet text-sm font-semibold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover disabled:opacity-50"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="flex flex-wrap items-center justify-center gap-2 pt-1 text-center text-xs font-medium text-vk-text-alt2">
            <span>Try a test account:</span>
            {(["alice", "bob"] as const).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => quickFill(name)}
                className="rounded-full border border-vk-border px-3 py-1 text-xs font-semibold text-vk-text transition-colors hover:bg-vk-highlight dark:border-vk-dark-border dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
              >
                Test account: {name}
              </button>
            ))}
          </p>
        </form>
      </EmailDetails>

      <p className="mt-6 text-center text-sm font-medium text-vk-text-alt">
        New to Dixlen?{" "}
        <Link href="/register" className="font-semibold text-vk-violet hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}

// --- Demo sign in --------------------------------------------------
// Demo-only: no server action (a static export cannot have one) and no
// no-JS path. Any credentials sign in as Marina, the demo persona; the
// "Enter the demo" button is the one-tap way in.
export function DemoSignInForm({ next }: { next?: string }) {
  const { login, user, loading } = useAuth();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const safeNext =
    next && next.startsWith("/") && !next.startsWith("//") ? next : "/feed";

  useEffect(() => {
    if (!loading && user) router.replace(safeNext);
  }, [loading, user, router, safeNext]);

  const enterDemo = async () => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await login("marina", "demo");
      // No window.location here: the useEffect above redirects with
      // router.replace (basePath-aware) as soon as the user is set.
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    const loginName = String(fd.get("login") ?? "").trim();
    const password = String(fd.get("password") ?? "");
    if (!loginName || !password) {
      setError("Enter your username or email and password.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      await login(loginName, password);
      // No window.location here: the useEffect above redirects with
      // router.replace (basePath-aware) as soon as the user is set.
    } catch {
      setError("Could not sign in. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // Fill the form with the demo persona. Fills only — never submits.
  const quickFill = () => {
    const form = formRef.current;
    if (!form) return;
    const loginInput = form.querySelector<HTMLInputElement>(
      'input[name="login"]',
    );
    const passwordInput = form.querySelector<HTMLInputElement>(
      'input[name="password"]',
    );
    if (loginInput) loginInput.value = "marina";
    if (passwordInput) passwordInput.value = "demo";
    setError("");
    loginInput?.focus();
  };

  return (
    <div>
      <h1 className="text-[26px] font-semibold text-vk-text dark:text-vk-dark-text">
        Sign in to Dixlen
      </h1>
      <p className="mt-1.5 text-sm font-medium leading-6 text-vk-text-alt">
        Profiles, a feed, groups, and messages. Pick up where you left off.
      </p>

      <div className="mt-6">
        <button
          type="button"
          onClick={() => void enterDemo()}
          disabled={busy}
          className="h-12 w-full rounded-[10px] bg-vk-violet text-sm font-semibold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover disabled:opacity-50"
        >
          {busy ? "Entering the demo…" : "Enter the demo as Marina"}
        </button>
        <p className="mt-2 text-center text-xs font-medium text-vk-text-alt2">
          Static preview — one tap, no account needed.
        </p>
      </div>

      <div className="mt-6">
        <ProviderButtons />
      </div>

      {DIVIDER}

      <EmailDetails summary={<>Continue with email</>}>
        <form
          ref={formRef}
          onSubmit={(e) => void submit(e)}
          className="space-y-4"
        >
          <FloatField
            id="login"
            name="login"
            label="Username or Email"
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
          {error && <ErrorBox message={error} />}
          <button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-[10px] bg-vk-violet text-sm font-semibold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover disabled:opacity-50"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="flex flex-wrap items-center justify-center gap-2 pt-1 text-center text-xs font-medium text-vk-text-alt2">
            <span>Static preview — any email and password works:</span>
            <button
              type="button"
              onClick={quickFill}
              className="rounded-full border border-vk-border px-3 py-1 text-xs font-semibold text-vk-text transition-colors hover:bg-vk-highlight dark:border-vk-dark-border dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
            >
              Test account: marina
            </button>
          </p>
        </form>
      </EmailDetails>

      <p className="mt-6 text-center text-sm font-medium text-vk-text-alt">
        New to Dixlen?{" "}
        <Link href="/register" className="font-semibold text-vk-violet hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}

// --- Demo register --------------------------------------------------
// Demo-only: no server action. Any details "create" the demo account —
// which is Marina, the demo persona.
export function DemoRegisterForm() {
  const { register, user, loading } = useAuth();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && user) router.replace("/feed");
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
    if (!email || !username || !password) {
      setError("Fill in every field.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== passwordRepeat) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await register(username, email, password);
      router.push("/feed");
    } catch {
      setError("Could not create your account. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h1 className="text-[26px] font-semibold text-vk-text dark:text-vk-dark-text">
        Create your account
      </h1>
      <p className="mt-1.5 text-sm font-medium leading-6 text-vk-text-alt">
        Join the feed, meet people in groups, and earn points as you go.
      </p>

      <div className="mt-6">
        <ProviderButtons />
      </div>

      {DIVIDER}

      <EmailDetails summary={<>Continue with email</>}>
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <FloatField
            id="email"
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            required
          />
          <FloatField
            id="username"
            name="username"
            label="Username"
            type="text"
            autoComplete="username"
            required
            maxLength={30}
            minLength={3}
          />
          <FloatField
            id="password"
            name="password"
            label="Password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
          />
          <FloatField
            id="password-repeat"
            name="password-repeat"
            label="Repeat Password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
          />
          <p className="text-xs font-medium leading-5 text-vk-text-alt2">
            Username: 3–30 characters, starts with a letter (letters,
            numbers, underscores). Password: at least 8 characters.
          </p>
          {error && <ErrorBox message={error} />}
          <button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-[10px] bg-vk-violet text-sm font-semibold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover disabled:opacity-50"
          >
            {busy ? "Creating your account…" : "Create account"}
          </button>
          <p className="pt-1 text-center text-xs font-medium text-vk-text-alt2">
            Static preview — this creates nothing; you sign in as Marina.
          </p>
        </form>
      </EmailDetails>

      <p className="mt-6 text-center text-sm font-medium text-vk-text-alt">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-vk-violet hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

// --- Register ---------------------------------------------------------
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
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await register(username, email, password);
      router.push("/");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError("That username or email is already taken.");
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
    <div>
      <h1 className="text-[26px] font-semibold text-vk-text dark:text-vk-dark-text">
        Create your account
      </h1>
      <p className="mt-1.5 text-sm font-medium leading-6 text-vk-text-alt">
        Join the feed, meet people in groups, and earn points as you go.
      </p>

      <div className="mt-6">
        <ProviderButtons />
      </div>

      {DIVIDER}

      <EmailDetails summary={<>Continue with email</>}>
        <form action={formAction} onSubmit={(e) => void submit(e)} className="space-y-4">
          <FloatField
            id="email"
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            required
          />
          <FloatField
            id="username"
            name="username"
            label="Username"
            type="text"
            autoComplete="username"
            required
            maxLength={30}
            minLength={3}
          />
          <FloatField
            id="password"
            name="password"
            label="Password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
          />
          <FloatField
            id="password-repeat"
            name="password-repeat"
            label="Repeat Password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
          />
          <p className="text-xs font-medium leading-5 text-vk-text-alt2">
            Username: 3–30 characters, starts with a letter (letters,
            numbers, underscores). Password: at least 8 characters.
          </p>
          {(error || serverState?.error) && (
            <ErrorBox message={error || serverState?.error || ""} />
          )}
          <button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-[10px] bg-vk-violet text-sm font-semibold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover disabled:opacity-50"
          >
            {busy ? "Creating your account…" : "Create account"}
          </button>
        </form>
      </EmailDetails>

      <p className="mt-6 text-center text-sm font-medium text-vk-text-alt">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-vk-violet hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
