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
import { RealApiError } from "../lib/real-api";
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
    <span className="ml-auto rounded-full bg-vk-highlight px-2 py-0.5 text-[11px] font-semibold text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
      Last used
    </span>
  );
}

// Google and Apple come first, as designed, but neither is wired to
// real OAuth yet. Clicking one says so plainly instead of failing
// silently or pretending to sign in.
export function ProviderButtons() {
  const [note, setNote] = useState<string | null>(null);
  const last = useLastAuth();

  const pick = (method: "google" | "apple") => {
    const label = method === "google" ? "Google" : "Apple";
    setNote(`${label} sign-in is not connected yet. Use email for now.`);
  };

  return (
    <div>
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => pick("google")}
          className="dx-btn dx-btn-outline w-full"
        >
          <span aria-hidden="true" className="text-base font-bold text-[#4285F4]">
            G
          </span>
          Continue with Google
          {last === "google" && <LastUsedBadge />}
        </button>
        <button
          type="button"
          onClick={() => pick("apple")}
          className="dx-btn w-full bg-vk-text text-white hover:opacity-90 dark:bg-white dark:text-vk-text"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-4 w-4">
            <path d="M16.7 12.9c0-2.4 2-3.6 2.1-3.7-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.9-1.6 0-3.1 1-4 2.4-1.7 2.9-.4 7.3 1.2 9.7.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.1-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8-.1 0-2.6-1-2.7-3.7zM14.5 5.6c.7-.8 1.1-1.9 1-3-1 0-2.1.6-2.8 1.4-.6.7-1.2 1.9-1 3 1.1.1 2.1-.6 2.8-1.4z" />
          </svg>
          Continue with Apple
          {last === "apple" && <LastUsedBadge />}
        </button>
      </div>
      {note && (
        <p role="status" className="mt-3 text-sm text-vk-text-alt dark:text-vk-dark-muted">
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
      className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40"
    >
      {message}
    </p>
  );
}

const DIVIDER = (
  <div className="my-5 flex items-center gap-3" aria-hidden="true">
    <span className="h-px flex-1 bg-vk-divider dark:bg-vk-dark-border" />
    <span className="text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">or</span>
    <span className="h-px flex-1 bg-vk-divider dark:bg-vk-dark-border" />
  </div>
);

// The email form lives in a native <details>: it opens without JS, so
// the no-JS server-action path can actually be reached on a slow
// connection. Inputs are uncontrolled with `name`s for the same reason.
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
      <summary className="dx-btn dx-btn-secondary w-full cursor-pointer list-none marker:hidden [&::-webkit-details-marker]:hidden">
        {summary}
      </summary>
      <div className="pt-5">{children}</div>
    </details>
  );
}

function AuthHeading({ title, sub }: { title: string; sub: string }) {
  return (
    <>
      <h1 className="text-2xl font-bold text-vk-text dark:text-vk-dark-text">{title}</h1>
      <p className="mt-1.5 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">{sub}</p>
    </>
  );
}

function LegalLine() {
  return (
    <p className="text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
      By creating an account you agree to the{" "}
      <Link href="/terms" className="font-semibold text-vk-violet hover:underline">
        Terms
      </Link>{" "}
      and{" "}
      <Link href="/privacy" className="font-semibold text-vk-violet hover:underline">
        Privacy policy
      </Link>
      . The Terms are also the community rules.
    </p>
  );
}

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

const SUBMIT_CLS = "dx-btn dx-btn-primary w-full";

// --- Sign in ----------------------------------------------------------
// Dual path: with JS, the submit handler signs in through the API
// client (localStorage token, instant redirect). Without JS, the form
// posts to the server action (form action), which sets the httpOnly
// cookie and redirects. Enter submits either way.
export function SignInForm({ action, next }: { action: AuthAction; next?: string }) {
  const { login, user, loading } = useAuth();
  const router = useRouter();
  const last = useLastAuth();
  const [serverState, formAction] = useActionState(action, null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";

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
      window.location.href = safeNext;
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

  const quickFill = (username: string) => {
    const form = formRef.current;
    if (!form) return;
    const loginInput = form.querySelector<HTMLInputElement>('input[name="login"]');
    const passwordInput = form.querySelector<HTMLInputElement>('input[name="password"]');
    if (loginInput) loginInput.value = username;
    if (passwordInput) passwordInput.value = "secret123";
    setError("");
    loginInput?.focus();
  };

  return (
    <div>
      <AuthHeading title="Sign in to Dixlen" sub="Use the account you already have." />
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
        <form ref={formRef} action={formAction} onSubmit={(e) => void submit(e)} className="space-y-4">
          <input type="hidden" name="next" value={next ?? ""} />
          <SignInFields />
          {(error || serverState?.error) && <ErrorBox message={error || serverState?.error || ""} />}
          <button type="submit" disabled={busy} className={SUBMIT_CLS}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="flex flex-wrap items-center justify-center gap-2 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
            <span>Try a test account:</span>
            {(["alice", "bob"] as const).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => quickFill(name)}
                className="dx-btn dx-btn-outline min-h-11 px-3"
              >
                {name}
              </button>
            ))}
          </p>
        </form>
      </EmailDetails>
      <p className="mt-6 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        New to Dixlen?{" "}
        <Link href="/register" className="font-semibold text-vk-violet hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}


// --- Real account (Cloudflare test backend) ------------------------
// Real username + password accounts. Messages are real (stored on the
// backend, delivered live); the rest of the site is still the demo
// preview in this step, and the copy says so plainly.
export function RealAccountForm() {
  const { loginReal, registerReal } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    const username = String(fd.get("real-username") ?? "").trim();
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
      router.replace("/messages");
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
    <div>
      <div className="dx-tabs" role="tablist" aria-label="Real account">
        {(["login", "register"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => { setMode(m); setError(""); }}
            className="dx-tab"
          >
            {m === "login" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>
      <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-4">
        <FloatField
          id="real-username"
          name="real-username"
          label="Username"
          type="text"
          autoComplete="username"
          required
          maxLength={24}
          minLength={3}
          hint="3 to 24 characters. Letters, numbers and underscores."
        />
        <FloatField
          id="real-password"
          name="real-password"
          label="Password"
          type="password"
          autoComplete={mode === "register" ? "new-password" : "current-password"}
          required
          minLength={8}
          hint="At least 8 characters."
        />
        {error && <ErrorBox message={error} />}
        <button type="submit" disabled={busy} className={SUBMIT_CLS}>
          {busy
            ? mode === "register" ? "Creating your account…" : "Signing in…"
            : mode === "register" ? "Create real account" : "Sign in to real account"}
        </button>
        <p className="text-center text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
          Real account: your messages are real and delivered live. The feed
          and other pages are still the demo preview for now.
        </p>
      </form>
    </div>
  );
}

// --- Demo sign in --------------------------------------------------
// Demo-only: no server action (a static export cannot have one) and no
// no-JS path. Any credentials sign in as Marina, the demo persona; the
// one-tap button is the main way in, so it is the one primary here.
export function DemoSignInForm({ next }: { next?: string }) {
  const { login, user, loading } = useAuth();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/feed";

  useEffect(() => {
    if (!loading && user) router.replace(safeNext);
  }, [loading, user, router, safeNext]);

  const enterDemo = async () => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await login("marina", "demo");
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
    } catch {
      setError("Could not sign in. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const quickFill = () => {
    const form = formRef.current;
    if (!form) return;
    const loginInput = form.querySelector<HTMLInputElement>('input[name="login"]');
    const passwordInput = form.querySelector<HTMLInputElement>('input[name="password"]');
    if (loginInput) loginInput.value = "marina";
    if (passwordInput) passwordInput.value = "demo";
    setError("");
    loginInput?.focus();
  };

  return (
    <div>
      <AuthHeading title="Sign in to Dixlen" sub="Enter the demo, or sign in with a real account to message real people." />
      <div className="mt-6">
        <button type="button" onClick={() => void enterDemo()} disabled={busy} className={SUBMIT_CLS}>
          {busy ? "Entering the demo…" : "Enter the demo as Marina"}
        </button>
        <p className="mt-2 text-center text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
          One tap, no account needed. You can look around before posting anything.
        </p>
      </div>
      {DIVIDER}
      <h2 className="mb-3 text-base font-bold text-vk-text dark:text-vk-dark-text">
        Real account
      </h2>
      <RealAccountForm />
      <div className="mt-6">
        <ProviderButtons />
      </div>
      {DIVIDER}
      <EmailDetails summary={<>Continue with email</>}>
        <form ref={formRef} onSubmit={(e) => void submit(e)} className="space-y-4">
          <SignInFields />
          {error && <ErrorBox message={error} />}
          <button type="submit" disabled={busy} className="dx-btn dx-btn-secondary w-full">
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="flex flex-wrap items-center justify-center gap-2 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
            <span>Any email and password works in the preview:</span>
            <button type="button" onClick={quickFill} className="dx-btn dx-btn-outline min-h-11 px-3">
              Fill in marina
            </button>
          </p>
        </form>
      </EmailDetails>
      <p className="mt-6 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        New to Dixlen?{" "}
        <Link href="/register" className="font-semibold text-vk-violet hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}

// --- Demo register --------------------------------------------------
// Demo-only: no server action. Any details "create" the demo account,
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
      setError("Passwords do not match. Type the same password twice.");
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
      <AuthHeading
        title="Create your account"
        sub="Join, look around first, and post when you are ready."
      />
      <div className="mt-6">
        <ProviderButtons />
      </div>
      {DIVIDER}
      <EmailDetails summary={<>Continue with email</>}>
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <RegisterFields />
          {error && <ErrorBox message={error} />}
          <LegalLine />
          <button type="submit" disabled={busy} className={SUBMIT_CLS}>
            {busy ? "Creating your account…" : "Create account"}
          </button>
          <p className="text-center text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
            Static preview. This creates nothing; you sign in as Marina.
          </p>
        </form>
      </EmailDetails>
      <p className="mt-6 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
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
    <div>
      <AuthHeading
        title="Create your account"
        sub="Join, look around first, and post when you are ready."
      />
      <div className="mt-6">
        <ProviderButtons />
      </div>
      {DIVIDER}
      <EmailDetails summary={<>Continue with email</>}>
        <form action={formAction} onSubmit={(e) => void submit(e)} className="space-y-4">
          <RegisterFields />
          {(error || serverState?.error) && <ErrorBox message={error || serverState?.error || ""} />}
          <LegalLine />
          <button type="submit" disabled={busy} className={SUBMIT_CLS}>
            {busy ? "Creating your account…" : "Create account"}
          </button>
        </form>
      </EmailDetails>
      <p className="mt-6 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-vk-violet hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
