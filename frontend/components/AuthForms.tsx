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
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { api, ApiError } from "../lib/api";
import { IS_DEMO } from "../lib/demo";
import { useAuth } from "../lib/auth";
import {
  RealApiError,
  TotpChallengeError,
  realResetPassword,
} from "../lib/real-api";
import { stripBasePath } from "../lib/profile-link";
import { FloatField } from "./FloatField";
import { DixlenLogo } from "./DixlenLogo";

export type AuthActionState = {
  error: string;
  recoveryCode?: string;
  /** Server asked for a two-factor code; show the totp_code field. */
  needTotp?: boolean;
  challengeToken?: string;
} | null;

/** True when a login failure is the two-factor challenge, however
 *  the backend spells it (code or message). */
export function isTotpChallenge(err: unknown): boolean {
  if (err instanceof TotpChallengeError) return true;
  const code = err instanceof RealApiError ? err.code : "";
  const message = err instanceof Error ? err.message : "";
  return /totp|2fa|two[-_ ]factor|authenticator/i.test(`${code} ${message}`);
}
export type AuthAction = (
  state: AuthActionState,
  formData: FormData,
) => Promise<AuthActionState>;

function ErrorBox({ message }: { message: string }) {
  return (
    <p
      role="alert"
      aria-live="assertive"
      className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light"
    >
      {message}
    </p>
  );
}

const SUBMIT_CLS = "dx-btn dx-btn-primary min-h-12 w-full text-[15px]";

/**
 * Validate + normalize the post-login destination. Anything that is
 * not a plain in-app path lands on the feed; dynamic routes the
 * static export cannot prerender (/@name, /u/name, /posts/<id>)
 * are rewritten to their query routes so login never lands on a
 * "profile/post is not here" 404. /posts with no id (the Shell gate
 * drops the query) restores the stashed post id from the link the
 * guest originally opened.
 */
function safeNextPath(raw: string | null | undefined, fallback = "/"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  let url: URL;
  try {
    url = new URL(raw, "https://dixlen.invalid");
  } catch {
    return fallback;
  }
  // A copied canonical link carries the /Dixlen basePath (twice
  // when an old doubled link is pasted back): strip it before
  // matching, or /Dixlen/posts/<id> falls through to the raw
  // return and the router re-adds the base -> /Dixlen/Dixlen/...
  const stripped = stripBasePath(url.pathname);
  const path = stripped.length > 1 && stripped.endsWith("/")
    ? stripped.slice(0, -1)
    : stripped;
  if (path === "/login" || path === "/register") return fallback;
  const profile = path.match(/^\/@([A-Za-z0-9_]{1,30})$/) ?? path.match(/^\/u\/([A-Za-z0-9_]{1,30})$/);
  if (profile) return `/u/?username=${encodeURIComponent(profile[1].toLowerCase())}`;
  if (path === "/u") {
    const username = (url.searchParams.get("username") ?? "").replace(/^@/, "");
    return /^[A-Za-z0-9_]{1,30}$/.test(username)
      ? `/u/?username=${encodeURIComponent(username.toLowerCase())}`
      : fallback;
  }
  const post = path.match(/^\/posts\/([^/]+)$/);
  if (post) {
    let id = "";
    try { id = decodeURIComponent(post[1]); } catch { return fallback; }
    return id && id !== "__none__" && id.length <= 128
      ? `/posts/?id=${encodeURIComponent(id)}`
      : fallback;
  }
  if (path === "/posts") {
    const id = url.searchParams.get("id") ?? "";
    if (id && id !== "__none__") return `/posts/?id=${encodeURIComponent(id)}`;
    try {
      const pending = window.sessionStorage.getItem("dixlen:pending-post-id");
      if (pending) {
        // Not removed here: this runs on every render, and removing
        // it would flip the destination back to "/" on re-render.
        // Cleared on successful login below.
        return `/posts/?id=${encodeURIComponent(pending)}`;
      }
    } catch { /* storage unavailable */ }
    return fallback;
  }
  return `${path}${url.search}${url.hash}`;
}

/** After signup (and after the recovery code is saved) new accounts
 *  land on onboarding first; it forwards to the original destination. */
function onboardingHref(destination: string): string {
  return destination === "/"
    ? "/onboarding"
    : `/onboarding?next=${encodeURIComponent(destination)}`;
}

// --- Live validation + password strength ------------------------------
// Client-side checks mirror the server rules so mistakes are caught
// while typing. They never ask the server whether a username exists:
// availability is only decided by the register request itself, and
// its failure message stays generic (see authErrorMessage).

export function usernameFieldError(value: string, max = 24, min = 3): string {
  const v = value.trim().replace(/^@/, "");
  if (!v) return "Enter a username.";
  if (v.length < min)
    return min > 3
      ? `Username needs at least ${min} characters (you have ${v.length}). Usernames under 5 characters are premium and will be available to buy later.`
      : `Username needs at least ${min} characters (you have ${v.length}).`;
  if (v.length > max) return `Username can be at most ${max} characters.`;
  if (!/^[a-zA-Z0-9_]+$/.test(v))
    return "Use only letters, numbers and underscores, with no spaces.";
  return "";
}

export function emailFieldError(value: string): string {
  const v = value.trim();
  if (!v) return "Enter your email address.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))
    return "That email address does not look complete. Check for a missing @ or domain.";
  return "";
}

export function passwordFieldError(value: string): string {
  if (!value) return "Enter a password.";
  if (value.length < 8)
    return `Password needs at least 8 characters (you have ${value.length}).`;
  if (value.length > 128)
    return `Password can be at most 128 characters (you have ${value.length}).`;
  return "";
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  tip: string;
}

export function passwordStrength(password: string): PasswordStrength {
  if (!password) return { score: 0, label: "", tip: "" };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password) && /[^a-zA-Z0-9]/.test(password)) score += 1;
  else if (/\d/.test(password) && password.length >= 10) score += 1;
  const labels = ["Too short", "Weak", "Fair", "Good", "Strong"];
  const tip =
    password.length < 8
      ? "Use at least 8 characters."
      : password.length < 12
        ? "Longer is stronger: 12 or more characters helps most."
        : !/\d/.test(password)
          ? "Add a number to make it harder to guess."
          : !/[^a-zA-Z0-9]/.test(password)
            ? "Add a symbol, like ! or -, for extra strength."
            : "This looks hard to guess. Do not reuse it on other sites.";
  return { score: score as PasswordStrength["score"], label: labels[score], tip };
}

const METER_COLORS = [
  "bg-vk-highlight dark:bg-vk-dark-alt",
  "bg-red-500",
  "bg-amber-500",
  "bg-lime-600",
  "bg-emerald-600",
];

export function PasswordStrengthMeter({ password }: { password: string }) {
  const { score, label, tip } = passwordStrength(password);
  // Rules are visible before typing starts, with required rules
  // separated from recommendations so nobody has to guess which
  // ones block signup.
  const checks: Array<[boolean, string]> = [
    [password.length >= 8, "At least 8 characters (required)"],
    [password.length > 0 && password.length <= 128, "At most 128 characters (required)"],
    [password.length >= 12, "12 or more characters (recommended)"],
    [/[a-zA-Z]/.test(password) && /\d/.test(password), "Letters and numbers (recommended)"],
    [/[^a-zA-Z0-9]/.test(password), "A symbol, like ! or - (recommended)"],
  ];
  return (
    <div className="mt-2">
      <div
        className="flex gap-1.5"
        role="meter"
        aria-label="Password strength"
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={score}
        aria-valuetext={label}
      >
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            aria-hidden="true"
            className={`h-1.5 flex-1 rounded-full ${i <= score ? METER_COLORS[score] : METER_COLORS[0]}`}
          />
        ))}
      </div>
      <p aria-live="polite" className="mt-1.5 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
        {password ? (
          <>
            <span className="font-semibold text-vk-text dark:text-vk-dark-text">{label}.</span>{" "}
            {tip}
          </>
        ) : (
          "Password rules:"
        )}
      </p>
      <ul className="mt-1 space-y-0.5 text-[13px] leading-5">
        {checks.map(([ok, text]) => (
          <li
            key={text}
            className={ok ? "text-emerald-700 dark:text-emerald-400" : "text-vk-text-alt dark:text-vk-dark-muted"}
          >
            <span aria-hidden="true">{ok ? "\u2713 " : "\u2022 "}</span>
            {text}
            <span className="sr-only">{ok ? " (done)" : " (not yet)"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Specific guidance without account enumeration: a failed sign-in
 * never says whether the username exists, and a failed sign-up never
 * says which detail is taken. Format problems are caught earlier by
 * the field validators, so what is left can stay generic.
 */
export function authErrorMessage(err: unknown, mode: "login" | "register"): string {
  const status =
    err instanceof RealApiError || err instanceof ApiError ? err.status : 0;
  if (status === 429)
    return "Too many attempts. Wait a few minutes, then try again.";
  if (mode === "login" && (status === 400 || status === 401 || status === 403 || status === 404))
    return "That username and password do not match. Check for typos and Caps Lock, or use Forgot password with your recovery code.";
  if (mode === "register" && (status === 400 || status === 403 || status === 409 || status === 422))
    return "We could not create an account with those details. If you already have an account, log in instead. Otherwise check the fields above and try a different username.";
  if (status >= 500)
    return "Dixlen had a problem on our side. Wait a moment and try again.";
  return "Could not reach the server. Check your connection and try again.";
}

/** Centered wordmark + tagline, the top of the IG-style landing. */
function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="text-center">
      <DixlenLogo className={`mx-auto ${compact ? "h-14 w-14" : "h-24 w-24"}`} />
      <h1
        className={`font-bold tracking-tight text-vk-text dark:text-vk-dark-text ${
          compact ? "mt-2 text-3xl" : "mt-3 text-[44px] leading-none"
        }`}
      >
        Dixlen
      </h1>
      {!compact && (
        <p className="mx-auto mt-3 max-w-sm text-[15px] leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          Your posts, your group, and DM text only two people can
          read. No ads.
        </p>
      )}
    </div>
  );
}

export const SIGNUP_CONSENT_ERROR =
  "Confirm you are 13 or older and agree to the Terms and Privacy policy to create an account.";

/**
 * Required explicit signup consent: the box starts unchecked, the
 * submit button stays disabled until it is checked, and the submit
 * handlers re-check it (Enter-key / no-JS paths included). The flag
 * is sent to the register endpoint as age_confirmed:true, which the
 * backend requires (400 consent_required without it). Links sit
 * outside the <label> so opening Terms/Privacy never toggles the box.
 */
function ConsentCheckbox({
  id,
  checked,
  error,
  onChange,
  onBlur,
}: {
  id: string;
  checked: boolean;
  error: string;
  onChange: (checked: boolean) => void;
  onBlur: () => void;
}) {
  const errorId = `${id}-error`;
  return (
    <div>
      <div className="flex min-h-11 items-start gap-3">
        <input
          id={id}
          name="age_confirmed"
          type="checkbox"
          value="true"
          required
          aria-required="true"
          aria-label="I am 13 or older and agree to Terms and Privacy"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          onBlur={onBlur}
          className="mt-0.5 h-5 w-5 shrink-0 accent-[#504ce0]"
        />
        <p className="text-sm leading-6 text-vk-text dark:text-vk-dark-text">
          <label htmlFor={id} className="cursor-pointer">
            I am 13 or older and agree to
          </label>{" "}
          <Link href="/terms" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
            Privacy
          </Link>
          .
        </p>
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-[13px] font-medium leading-5 text-vk-error dark:text-vk-error-light">
          {error}
        </p>
      )}
    </div>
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
  if (status >= 500)
    return "Dixlen had a problem on our side. Wait a moment and try again.";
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
  const [retyped, setRetyped] = useState("");
  const normalizeCode = (value: string) =>
    value.replace(/\s+/g, "").toLowerCase();
  const retypeMatches =
    retyped.trim() !== "" && normalizeCode(retyped) === normalizeCode(code);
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
      <div>
        <label
          htmlFor="recovery-code-retype"
          className="text-sm font-semibold text-vk-text dark:text-vk-dark-text"
        >
          Type the code back to confirm you saved it
        </label>
        <input
          id="recovery-code-retype"
          type="text"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={retyped}
          onChange={(e) => setRetyped(e.target.value)}
          placeholder="Paste or type your recovery code"
          aria-invalid={retyped.trim() !== "" && !retypeMatches ? true : undefined}
          aria-describedby="recovery-code-retype-status"
          className="dx-input mt-2 font-mono"
        />
        <p
          id="recovery-code-retype-status"
          role="status"
          className={`mt-1.5 text-[13px] leading-5 ${
            retypeMatches
              ? "font-semibold text-emerald-700 dark:text-emerald-400"
              : "text-vk-text-alt dark:text-vk-dark-muted"
          }`}
        >
          {retypeMatches
            ? "That matches. Keep the saved copy somewhere only you can reach."
            : retyped.trim()
              ? "That does not match yet. Check for missing or swapped characters."
              : "This step proves the copy you saved is complete and readable."}
        </p>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-vk-text dark:text-vk-dark-text">
        <input
          type="checkbox"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
          className="h-5 w-5 shrink-0 accent-[#504ce0]"
        />
        I saved this code somewhere safe, and I understand it will not
        be shown again.
      </label>
      <button
        type="button"
        disabled={!saved || !retypeMatches}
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
  const [values, setValues] = useState({ username: "", code: "", password: "", repeat: "" });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const fieldError = (key: string): string => {
    if (!touched[key]) return "";
    if (key === "username") return usernameFieldError(values.username, 30);
    if (key === "code") return values.code.trim() ? "" : "Enter the recovery code you saved at signup.";
    if (key === "password") return passwordFieldError(values.password);
    if (key === "repeat")
      return values.repeat && values.repeat !== values.password
        ? "Passwords do not match yet. Type the same password twice."
        : "";
    return "";
  };
  const track = (key: keyof typeof values) => ({
    onChange: (e: { target: { value: string } }) =>
      setValues((v) => ({ ...v, [key]: e.target.value })),
    onBlur: () => setTouched((t) => ({ ...t, [key]: true })),
  });

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setTouched({ username: true, code: true, password: true, repeat: true });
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
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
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
        placeholder="your_handle"
        autoCapitalize="none"
        spellCheck={false}
        error={fieldError("username")}
        {...track("username")}
      />
      <FloatField
        id="reset-code"
        name="reset-code"
        label="Recovery code"
        type="text"
        autoComplete="one-time-code"
        required
        placeholder="The code you saved at signup"
        autoCapitalize="none"
        spellCheck={false}
        error={fieldError("code")}
        {...track("code")}
      />
      <div>
        <FloatField
          id="reset-password"
          name="reset-password"
          label="New password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          placeholder="At least 8 characters"
          hint="At least 8 characters. Longer is stronger."
          error={fieldError("password")}
          {...track("password")}
        />
        <PasswordStrengthMeter password={values.password} />
      </div>
      <FloatField
        id="reset-password-repeat"
        name="reset-password-repeat"
        label="Repeat new password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        placeholder="Type it again"
        error={fieldError("repeat")}
        {...track("repeat")}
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

/** Two-factor challenge field. Hidden until the server asks for a
 *  code (or the user opens it), so password-only accounts never see
 *  a confusing extra box. The value posts as `totp_code`. */
function TotpField({
  open,
  onOpen,
  value,
  onChange,
}: {
  open: boolean;
  onOpen: () => void;
  value: string;
  onChange: (value: string) => void;
}) {
  if (!open) {
    return (
      <p className="text-center text-sm">
        <button
          type="button"
          onClick={onOpen}
          className="min-h-11 font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
        >
          Use a two-factor code
        </button>
      </p>
    );
  }
  return (
    <FloatField
      id="totp-code"
      name="totp_code"
      label="Two-factor code"
      type="text"
      autoComplete="one-time-code"
      inputMode="numeric"
      placeholder="6-digit code from your authenticator app"
      hint="Only needed when two-factor authentication is on for this account."
      defaultValue={value}
      onChange={(e: { target: { value: string } }) => onChange(e.target.value)}
    />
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
  const { loginReal, loginTotp, registerReal, loginGuest } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [view, setView] = useState<"form" | "forgot" | "code">("form");
  const [code, setCode] = useState("");
  const [codeAfter, setCodeAfter] = useState<"app" | "login">("app");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [values, setValues] = useState({ username: "", password: "" });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [consent, setConsent] = useState(false);
  const [consentError, setConsentError] = useState("");
  const [totpOpen, setTotpOpen] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const destination = safeNextPath(next);
  const fieldError = (key: "username" | "password"): string => {
    if (!touched[key]) return "";
    return key === "username"
      ? usernameFieldError(values.username, 24, mode === "register" ? 5 : 3)
      : passwordFieldError(values.password);
  };
  const track = (key: keyof typeof values) => ({
    onChange: (e: { target: { value: string } }) =>
      setValues((v) => ({ ...v, [key]: e.target.value })),
    onBlur: () => setTouched((t) => ({ ...t, [key]: true })),
  });

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    const username = String(fd.get("real-username") ?? "")
      .trim()
      .replace(/^@/, "");
    const password = String(fd.get("real-password") ?? "");
    setError("");
    setTouched({ username: true, password: true });
    const usernameError = usernameFieldError(
      username, 24, mode === "register" ? 5 : 3);
    if (usernameError) {
      setError(usernameError);
      return;
    }
    if (passwordFieldError(password)) {
      setError(passwordFieldError(password));
      return;
    }
    if (mode === "register" && !consent) {
      setConsentError(SIGNUP_CONSENT_ERROR);
      setError(SIGNUP_CONSENT_ERROR);
      return;
    }
    setBusy(true);
    try {
      if (mode === "register") {
        onRegistering?.();
        const recoveryCode = await registerReal(username, password, consent);
        if (recoveryCode) {
          setCode(recoveryCode);
          setCodeAfter("app");
          setView("code");
          return;
        }
        router.replace(onboardingHref(destination));
        return;
      }
      if (challengeToken) {
        if (!totpCode.trim()) {
          setError("Enter the 6-digit code from your authenticator app.");
          return;
        }
        await loginTotp(challengeToken, totpCode);
      } else {
        await loginReal(username, password, totpCode || undefined);
      }
      try { window.sessionStorage.removeItem("dixlen:pending-post-id"); } catch { /* ignore */ }
      router.replace(destination);
    } catch (err) {
      if (mode === "login" && isTotpChallenge(err)) {
        if (err instanceof TotpChallengeError) {
          setChallengeToken(err.challengeToken);
        }
        setTotpOpen(true);
        setError(
          totpCode
            ? "That two-factor code did not work. Wait for the next code in your authenticator app and try again."
            : "This account uses two-factor authentication. Enter the 6-digit code from your authenticator app.",
        );
      } else {
        setError(authErrorMessage(err, mode));
      }
    } finally {
      setBusy(false);
    }
  };

  if (view === "code") {
    return (
      <RecoveryCodePanel
        code={code}
        continueLabel={codeAfter === "app" ? "Continue" : "Continue to log in"}
        onContinue={() => {
          setCode("");
          if (codeAfter === "app") {
            // Recovery code first, onboarding second: this order is
            // the gate, onboarding never jumps ahead of the code.
            router.replace(onboardingHref(destination));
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
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
      <FloatField
        id="real-username"
        name="real-username"
        label="Username"
        type="text"
        autoComplete="username"
        required
        maxLength={24}
        minLength={mode === "register" ? 5 : 3}
        placeholder="your_handle"
        autoCapitalize="none"
        spellCheck={false}
        error={fieldError("username")}
        hint={mode === "register" ? "5 to 24 characters. Letters, numbers and underscores. This is your @handle." : undefined}
        {...track("username")}
      />
      <div>
        <FloatField
          id="real-password"
          name="real-password"
          label="Password"
          type="password"
          autoComplete={mode === "register" ? "new-password" : "current-password"}
          required
          minLength={8}
          placeholder={mode === "register" ? "At least 8 characters" : "Your password"}
          error={fieldError("password")}
          hint={mode === "register" ? "You will get a recovery code to save; there is no email reset." : undefined}
          {...track("password")}
        />
        {mode === "register" && <PasswordStrengthMeter password={values.password} />}
      </div>
      {notice && (
        <p role="status" className="rounded-[10px] border border-vk-border bg-vk-card-alt px-4 py-3 text-sm font-medium text-vk-text dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text">
          {notice}
        </p>
      )}
      {error && <ErrorBox message={error} />}
      {mode === "login" && (
        <TotpField
          open={totpOpen}
          onOpen={() => setTotpOpen(true)}
          value={totpCode}
          onChange={setTotpCode}
        />
      )}
      {mode === "register" && (
        <ConsentCheckbox
          id="real-age-confirmed"
          checked={consent}
          error={consentError}
          onChange={(checked) => {
            setConsent(checked);
            if (checked) setConsentError("");
          }}
          onBlur={() => {
            if (!consent) setConsentError(SIGNUP_CONSENT_ERROR);
          }}
        />
      )}
      <button
        type="submit"
        disabled={busy || (mode === "register" && !consent)}
        className={SUBMIT_CLS}
      >
        {busy
          ? mode === "register"
            ? "Creating your account…"
            : "Logging in…"
          : mode === "register"
            ? "Create account"
            : "Log in"}
      </button>
      {mode === "login" && (
        <>
          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-vk-border dark:bg-vk-dark-border" />
            <span className="text-xs font-medium text-vk-text-alt dark:text-vk-dark-muted">or</span>
            <span className="h-px flex-1 bg-vk-border dark:bg-vk-dark-border" />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              setError("");
              try {
                await loginGuest();
                router.replace(destination);
              } catch {
                setError("Guest entry is unavailable right now. Try again in a moment.");
              } finally {
                setBusy(false);
              }
            }}
            className="min-h-12 w-full rounded-full border border-vk-border bg-vk-card px-5 text-[15px] font-semibold text-vk-text transition hover:border-vk-violet hover:text-vk-violet-ink disabled:opacity-60 dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text dark:hover:text-vk-violet-light"
          >
            Continue as guest
          </button>
          <p className="-mt-2 text-center text-xs text-vk-text-alt dark:text-vk-dark-muted">
            A real sample account to look around. No sign-up needed.
          </p>
        </>
      )}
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
            <Link
              href={destination === "/" ? "/register" : `/register?next=${encodeURIComponent(destination)}`}
              className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
            >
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
          href={destination === "/" ? "/register" : `/register?next=${encodeURIComponent(destination)}`}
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
  const searchParams = useSearchParams();
  const destination = safeNextPath(searchParams.get("next"));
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
        <RealAccountForm initialMode="register" next={destination} onRegistering={() => setRegistering(true)} />
      </div>
    </div>
  );
}

// --- Normal-build sign in / register ----------------------------------
// Same landing; Log in reveals the email form. With JS the submit
// handler signs in through the API client; without JS the form posts
// to the server action (httpOnly cookie + redirect).

type TrackProps = {
  onChange: (e: { target: { value: string } }) => void;
  onBlur: () => void;
};

function SignInFields({
  errors,
  track,
}: {
  errors: Record<string, string>;
  track: (key: string) => TrackProps;
}) {
  return (
    <>
      <FloatField
        id="login"
        name="login"
        label="Username or email"
        type="text"
        autoComplete="username"
        required
        placeholder="your_handle or you@example.com"
        autoCapitalize="none"
        spellCheck={false}
        error={errors.login}
        {...track("login")}
      />
      <FloatField
        id="password"
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        required
        placeholder="Your password"
        error={errors.password}
        {...track("password")}
      />
    </>
  );
}

function RegisterFields({
  errors,
  track,
  password,
}: {
  errors: Record<string, string>;
  track: (key: string) => TrackProps;
  password: string;
}) {
  return (
    <>
      <FloatField
        id="email"
        name="email"
        label="Email"
        type="email"
        autoComplete="email"
        required
        placeholder="you@example.com"
        autoCapitalize="none"
        spellCheck={false}
        inputMode="email"
        error={errors.email}
        {...track("email")}
      />
      <FloatField
        id="username"
        name="username"
        label="Username"
        type="text"
        autoComplete="username"
        required
        maxLength={24}
        minLength={5}
        placeholder="your_handle"
        autoCapitalize="none"
        spellCheck={false}
        error={errors.username}
        hint="5 to 24 characters. Letters, numbers and underscores."
        {...track("username")}
      />
      <div>
        <FloatField
          id="password"
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          placeholder="At least 8 characters"
          error={errors.password}
          hint="At least 8 characters. Longer is stronger."
          {...track("password")}
        />
        <PasswordStrengthMeter password={password} />
      </div>
      <FloatField
        id="password-repeat"
        name="password-repeat"
        label="Repeat password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        placeholder="Type it again"
        error={errors.repeat}
        {...track("repeat")}
      />
    </>
  );
}

export function SignInForm({ action, next }: { action: AuthAction; next?: string }) {
  const { login, loginTotp, user, loading } = useAuth();
  const router = useRouter();
  const [serverState, formAction] = useActionState(action, null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [view, setView] = useState<"form" | "forgot" | "code">("form");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [totpOpen, setTotpOpen] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const destination = safeNextPath(next);
  const track = (key: string): TrackProps => ({
    onChange: (e) => setValues((v) => ({ ...v, [key]: e.target.value })),
    onBlur: () => setTouched((t) => ({ ...t, [key]: true })),
  });
  const fieldErrors: Record<string, string> = {
    login: touched.login && !values.login?.trim() ? "Enter your username or email." : "",
    password: touched.password ? passwordFieldError(values.password ?? "") : "",
  };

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
    setTouched({ login: true, password: true });
    if (!loginName) {
      setError("Enter your username or email.");
      return;
    }
    if (passwordFieldError(password)) {
      setError(passwordFieldError(password));
      return;
    }
    setBusy(true);
    try {
      if (challengeToken) {
        if (!totpCode.trim()) {
          setError("Enter the 6-digit code from your authenticator app.");
          return;
        }
        await loginTotp(challengeToken, totpCode);
      } else {
        await login(loginName, password, totpCode || undefined);
      }
      window.location.href = destination;
    } catch (err) {
      if (isTotpChallenge(err)) {
        if (err instanceof TotpChallengeError) {
          setChallengeToken(err.challengeToken);
        }
        setTotpOpen(true);
        setError(
          totpCode
            ? "That two-factor code did not work. Wait for the next code in your authenticator app and try again."
            : "This account uses two-factor authentication. Enter the 6-digit code from your authenticator app.",
        );
      } else {
        setError(authErrorMessage(err, "login"));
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
        noValidate
        className="mt-8 space-y-4"
      >
        <input type="hidden" name="next" value={next ?? ""} />
        {(challengeToken || serverState?.challengeToken) && (
          <input
            type="hidden"
            name="challenge_token"
            value={challengeToken || serverState?.challengeToken || ""}
          />
        )}
        <SignInFields errors={fieldErrors} track={track} />
        {notice && (
          <p role="status" className="rounded-[10px] border border-vk-border bg-vk-card-alt px-4 py-3 text-sm font-medium text-vk-text dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text">
            {notice}
          </p>
        )}
        {(error || serverState?.error) && (
          <ErrorBox message={error || serverState?.error || ""} />
        )}
        <TotpField
          open={totpOpen || Boolean(serverState?.needTotp)}
          onOpen={() => setTotpOpen(true)}
          value={totpCode}
          onChange={setTotpCode}
        />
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
  const [values, setValues] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [consent, setConsent] = useState(false);
  const [consentError, setConsentError] = useState("");
  // The submit button only becomes consent-disabled after hydration:
  // server-rendered disabled would strand the no-JS server-action
  // path (nothing could ever enable it). Without JS the required
  // checkbox + the server action's own consent check block signup.
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const track = (key: string): TrackProps => ({
    onChange: (e) => setValues((v) => ({ ...v, [key]: e.target.value })),
    onBlur: () => setTouched((t) => ({ ...t, [key]: true })),
  });
  const fieldErrors: Record<string, string> = {
    email: touched.email ? emailFieldError(values.email ?? "") : "",
    username: touched.username ? usernameFieldError(values.username ?? "", 24, 5) : "",
    password: touched.password ? passwordFieldError(values.password ?? "") : "",
    repeat:
      touched.repeat && values.repeat && values.repeat !== values.password
        ? "Passwords do not match yet. Type the same password twice."
        : "",
  };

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
    setTouched({ email: true, username: true, password: true, repeat: true });
    if (emailFieldError(email)) {
      setError(emailFieldError(email));
      return;
    }
    if (usernameFieldError(username, 24, 5)) {
      setError(usernameFieldError(username, 24, 5));
      return;
    }
    if (passwordFieldError(password)) {
      setError(passwordFieldError(password));
      return;
    }
    if (password !== passwordRepeat) {
      setError("Passwords do not match. Type the same password twice.");
      return;
    }
    if (!consent) {
      setConsentError(SIGNUP_CONSENT_ERROR);
      setError(SIGNUP_CONSENT_ERROR);
      return;
    }
    setBusy(true);
    setRegistering(true);
    try {
      const recoveryCode = await register(username, email, password, consent);
      if (recoveryCode) {
        setCode(recoveryCode);
        return;
      }
      router.push("/onboarding");
    } catch (err) {
      setRegistering(false);
      setError(authErrorMessage(err, "register"));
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
            continueLabel="Continue"
            onContinue={() => router.push("/onboarding")}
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
        noValidate
        className="mt-8 space-y-4"
      >
        <RegisterFields errors={fieldErrors} track={track} password={values.password ?? ""} />
        {(error || serverState?.error) && (
          <ErrorBox message={error || serverState?.error || ""} />
        )}
        <ConsentCheckbox
          id="age-confirmed"
          checked={consent}
          error={consentError}
          onChange={(checked) => {
            setConsent(checked);
            if (checked) setConsentError("");
          }}
          onBlur={() => {
            if (!consent) setConsentError(SIGNUP_CONSENT_ERROR);
          }}
        />
        <button type="submit" disabled={busy || (hydrated && !consent)} className={SUBMIT_CLS}>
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
