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
import { api, ApiError } from "../lib/api";
import { IS_DEMO } from "../lib/demo";
import { assetUrl } from "../lib/asset";
import { useAuth } from "../lib/auth";
import { RealApiError, realResetPassword } from "../lib/real-api";
import { FloatField } from "./FloatField";

export type AuthActionState = { error: string; recoveryCode?: string } | null;
export type AuthAction = (
  state: AuthActionState,
  formData: FormData,
) => Promise<AuthActionState>;

function ErrorBox({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light"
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
    <p className="mx-auto max-w-[36ch] text-balance text-center text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
      By creating an account, you agree to our{" "}
      <Link href="/terms" className="whitespace-nowrap font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
        Terms
      </Link>{" "}
      <span className="whitespace-nowrap">
        and{" "}
        <Link href="/privacy" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
          Privacy policy
        </Link>
        .
      </span>
    </p>
  );
}

// --- Recovery code (no email reset exists) ----------------------------
// Dixlen accounts have no email, so there is no email password reset.
// The recovery code shown once at signup (and re-issued on reset /
// from Settings) is the only way back in. Copy stays honest about it.

export function recoveryErrorMessage(err: unknown): string {
  const status =
    err instanceof RealApiError || err instanceof ApiError ? err.status : 0;
  if (status === 429) {
    return "Too many attempts. Wait a few minutes, then try again.";
  }
  if (status === 400 || status === 401 || status === 403 || status === 404) {
    return "That username and recovery code do not match. Check both and try again.";
  }
  if (err instanceof RealApiError || err instanceof ApiError) return err.message;
  return "Could not reach the server. Check your connection and try again.";
}

export function RecoveryCodePanel({
  code,
  continueLabel = "Continue",
  onContinue,
}: {
  code: string;
  continueLabel?: string;
  onContinue: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="space-y-4">
      <div className="rounded-[14px] border border-vk-border bg-vk-card-alt p-4 dark:border-vk-dark-border dark:bg-vk-dark-alt">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Save your recovery code
        </h2>
        <p className="mt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          Dixlen has no email password reset. If you forget your password,
          this code is the only way back into your account. It is shown
          once and will not be shown again, so save it somewhere safe now.
        </p>
        <p
          className="mt-3 select-all break-all rounded-[10px] bg-white px-4 py-3 text-center font-mono text-[15px] font-semibold tracking-wide text-vk-text dark:bg-vk-dark-card dark:text-vk-dark-text"
          aria-label="Your recovery code"
        >
          {code}
        </p>
        <button
          type="button"
          onClick={() => void copy()}
          className="dx-btn dx-btn-secondary mt-3 min-h-11 w-full text-sm"
        >
          {copied ? "Copied" : "Copy code"}
        </button>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-vk-text dark:text-vk-dark-text">
        <input
          type="checkbox"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
          className="h-5 w-5 shrink-0 accent-[#504ce0]"
        />
        I saved this code somewhere safe.
      </label>
      <button
        type="button"
        disabled={!saved}
        onClick={onContinue}
        className={SUBMIT_CLS}
      >
        {continueLabel}
      </button>
    </div>
  );
}

function RecoveryResetForm({
  onDone,
  onBack,
}: {
  onDone: (newCode: string) => void;
  onBack: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    const username = String(fd.get("reset-username") ?? "")
      .trim()
      .replace(/^@/, "");
    const recoveryCode = String(fd.get("reset-code") ?? "").trim();
    const newPassword = String(fd.get("reset-password") ?? "");
    const repeat = String(fd.get("reset-password-repeat") ?? "");
    setError("");
    if (!username || !recoveryCode) {
      setError("Enter your username and your recovery code.");
      return;
    }
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== repeat) {
      setError("Passwords do not match. Type the same password twice.");
      return;
    }
    setBusy(true);
    try {
      const { recovery_code } = IS_DEMO
        ? await realResetPassword(username, recoveryCode, newPassword)
        : await api.resetPassword({
            username: username.toLowerCase(),
            recovery_code: recoveryCode,
            new_password: newPassword,
          });
      onDone(recovery_code);
    } catch (err) {
      setError(recoveryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Dixlen has no email password reset. Use the recovery code you saved
        when you created your account. It stops working after this reset
        and you will get a new one.
      </p>
      <FloatField
        id="reset-username"
        name="reset-username"
        label="Username"
        type="text"
        autoComplete="username"
        required
        maxLength={30}
      />
      <FloatField
        id="reset-code"
        name="reset-code"
        label="Recovery code"
        type="text"
        autoComplete="one-time-code"
        required
      />
      <FloatField
        id="reset-password"
        name="reset-password"
        label="New password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        hint="At least 8 characters."
      />
      <FloatField
        id="reset-password-repeat"
        name="reset-password-repeat"
        label="Repeat new password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
      />
      {error && <ErrorBox message={error} />}
      <button type="submit" disabled={busy} className={SUBMIT_CLS}>
        {busy ? "Resetting…" : "Reset password"}
      </button>
      <p className="text-center text-sm">
        <button
          type="button"
          onClick={onBack}
          className="min-h-11 font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
        >
          Back to log in
        </button>
      </p>
    </form>
  );
}

// --- Real account form ------------------------------------------------
// Real username + password accounts on the backend. Used by the
// static-export login/register pages (the live site) in both modes.

export function RealAccountForm({
  initialMode = "login",
  next,
  onRegistering,
}: {
  initialMode?: "login" | "register";
  next?: string;
  /** Parent pages redirect signed-in users away; hold that redirect
   *  while registering so the one-time recovery code can be shown. */
  onRegistering?: () => void;
}) {
  const { loginReal, registerReal } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [view, setView] = useState<"form" | "forgot" | "code">("form");
  const [code, setCode] = useState("");
  const [codeAfter, setCodeAfter] = useState<"app" | "login">("app");
  const [notice, setNotice] = useState("");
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
      if (mode === "register") {
        onRegistering?.();
        const recoveryCode = await registerReal(username, password);
        if (recoveryCode) {
          setCode(recoveryCode);
          setCodeAfter("app");
          setView("code");
          return;
        }
      } else {
        await loginReal(username, password);
      }
      router.replace(destination);
    } catch (err) {
      setError(
        err instanceof RealApiError && err.status === 429
          ? "Too many attempts. Wait a few minutes, then try again."
          : err instanceof RealApiError
            ? err.message
            : "Could not reach the server. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (view === "code") {
    return (
      <RecoveryCodePanel
        code={code}
        continueLabel={codeAfter === "app" ? "Continue to Dixlen" : "Continue to log in"}
        onContinue={() => {
          setCode("");
          if (codeAfter === "app") {
            router.replace(destination);
          } else {
            setMode("login");
            setNotice("Password changed. Log in with your new password.");
            setView("form");
          }
        }}
      />
    );
  }

  if (view === "forgot") {
    return (
      <RecoveryResetForm
        onBack={() => setView("form")}
        onDone={(newCode) => {
          setCode(newCode);
          setCodeAfter("login");
          setView("code");
        }}
      />
    );
  }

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
        hint={mode === "register" ? "At least 8 characters. You will get a recovery code to save; there is no email reset." : undefined}
      />
      {notice && (
        <p role="status" className="rounded-[10px] border border-vk-border bg-vk-card-alt px-4 py-3 text-sm font-medium text-vk-text dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text">
          {notice}
        </p>
      )}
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
      {mode === "login" && (
        <p className="text-center text-sm">
          <button
            type="button"
            onClick={() => {
              setError("");
              setNotice("");
              setView("forgot");
            }}
            className="min-h-11 font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
          >
            Forgot password?
          </button>
        </p>
      )}
      <p className="text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        {mode === "login" ? (
          <>
            New to Dixlen?{" "}
            <Link href="/register" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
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
              className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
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
          className="mt-3 flex min-h-12 w-full items-center justify-center rounded-full text-[15px] font-semibold text-vk-violet-ink transition-colors hover:bg-vk-violet-soft dark:text-vk-violet-light dark:hover:bg-vk-dark-alt"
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
  const [registering, setRegistering] = useState(false);

  useEffect(() => {
    if (!loading && user && !registering) router.replace("/");
  }, [loading, user, registering, router]);

  return (
    <div className="dx-fade-in">
      <Wordmark compact />
      <p className="mt-3 text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Create your account and claim your @handle.
      </p>
      <div className="mt-8">
        <RealAccountForm initialMode="register" next="/" onRegistering={() => setRegistering(true)} />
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
  const [view, setView] = useState<"form" | "forgot" | "code">("form");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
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
      if (err instanceof ApiError && err.status === 429) {
        setError("Too many attempts. Wait a few minutes, then try again.");
      } else if (err instanceof ApiError && err.status === 401) {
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
          className="mt-3 flex min-h-12 w-full items-center justify-center rounded-full text-[15px] font-semibold text-vk-violet-ink transition-colors hover:bg-vk-violet-soft dark:text-vk-violet-light dark:hover:bg-vk-dark-alt"
        >
          Create account
        </Link>
      </div>
    );
  }

  if (view === "code") {
    return (
      <div className="dx-fade-in">
        <Wordmark compact />
        <div className="mt-8">
          <RecoveryCodePanel
            code={code}
            continueLabel="Continue to log in"
            onContinue={() => {
              setCode("");
              setNotice("Password changed. Log in with your new password.");
              setView("form");
            }}
          />
        </div>
      </div>
    );
  }

  if (view === "forgot") {
    return (
      <div className="dx-fade-in">
        <Wordmark compact />
        <div className="mt-8">
          <RecoveryResetForm
            onBack={() => setView("form")}
            onDone={(newCode) => {
              setCode(newCode);
              setView("code");
            }}
          />
        </div>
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
        {notice && (
          <p role="status" className="rounded-[10px] border border-vk-border bg-vk-card-alt px-4 py-3 text-sm font-medium text-vk-text dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text">
            {notice}
          </p>
        )}
        {(error || serverState?.error) && (
          <ErrorBox message={error || serverState?.error || ""} />
        )}
        <button type="submit" disabled={busy} className={SUBMIT_CLS}>
          {busy ? "Logging in…" : "Log in"}
        </button>
        <p className="text-center text-sm">
          <button
            type="button"
            onClick={() => {
              setError("");
              setNotice("");
              setView("forgot");
            }}
            className="min-h-11 font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
          >
            Forgot password?
          </button>
        </p>
        <p className="text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          New to Dixlen?{" "}
          <Link href="/register" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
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
  const [code, setCode] = useState("");
  const [registering, setRegistering] = useState(false);

  useEffect(() => {
    if (!loading && user && !registering) router.replace("/");
  }, [loading, user, registering, router]);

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
    setRegistering(true);
    try {
      const recoveryCode = await register(username, email, password);
      if (recoveryCode) {
        setCode(recoveryCode);
        return;
      }
      router.push("/");
    } catch (err) {
      setRegistering(false);
      if (err instanceof ApiError && err.status === 429) {
        setError("Too many attempts. Wait a few minutes, then try again.");
      } else if (err instanceof ApiError && err.status === 409) {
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

  const shownCode = code || serverState?.recoveryCode || "";
  if (shownCode) {
    return (
      <div className="dx-fade-in">
        <Wordmark compact />
        <div className="mt-8">
          <RecoveryCodePanel
            code={shownCode}
            continueLabel="Continue to Dixlen"
            onContinue={() => router.push("/")}
          />
        </div>
      </div>
    );
  }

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
          <Link href="/login" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
            Log in
          </Link>
        </p>
      </form>
    </div>
  );
}
