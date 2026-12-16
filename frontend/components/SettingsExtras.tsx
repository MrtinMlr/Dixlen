"use client";

// Settings panels for the frontend UX batch: two-factor (TOTP)
// enrollment and the device-local content/privacy controls (read
// receipts, presence, autoplay, sensitive-media blur, muted
// keywords). Local controls say they are device settings; nothing
// here pretends a server endpoint exists when it does not.

import { useEffect, useState } from "react";
import {
  setLocalPrefs,
  useLocalPrefs,
  type LocalPrefs,
} from "../lib/local-prefs";
import {
  disableTwoFactor,
  enrollTwoFactor,
  getTwoFactorStatus,
  isTwoFactorUnavailable,
  syncPrivacyPrefs,
  verifyTwoFactor,
  type TwoFactorEnrollment,
} from "../lib/settings-api";
import { RealApiError } from "../lib/real-api";

const NOTE =
  "text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted";
const ERROR =
  "rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light";

function errorText(err: unknown, fallback: string): string {
  if (isTwoFactorUnavailable(err)) {
    return "Two-factor authentication is not available on the server yet, so nothing was changed.";
  }
  return err instanceof RealApiError || err instanceof Error
    ? err.message
    : fallback;
}

// --- Two-factor -------------------------------------------------------

const twoFactorHintKey = (username: string) =>
  `dixlen-2fa-enabled:${username.toLowerCase()}`;

export function TwoFactorPanel({ username }: { username: string }) {
  const [enabledHint, setEnabledHint] = useState<boolean | null>(() => {
    try {
      const raw = window.localStorage.getItem(twoFactorHintKey(username));
      return raw === "1" ? true : raw === "0" ? false : null;
    } catch {
      return null;
    }
  });
  const [enrollment, setEnrollment] = useState<TwoFactorEnrollment | null>(
    null,
  );
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);

  // Server truth for enabled state (GET /auth/totp); the local
  // hint only covers the moment before it answers.
  useEffect(() => {
    let cancelled = false;
    getTwoFactorStatus()
      .then((enabled) => {
        if (!cancelled && enabled !== null) setEnabledHint(enabled);
      })
      .catch(() => {
        /* keep the local hint */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const remember = (enabled: boolean) => {
    setEnabledHint(enabled);
    try {
      window.localStorage.setItem(twoFactorHintKey(username), enabled ? "1" : "0");
    } catch {
      /* hint only */
    }
  };

  const startEnroll = async () => {
    if (busy || !password) {
      if (!password) setError("Enter your password to start two-factor setup.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await enrollTwoFactor(password);
      if (!next.secret && !next.otpauthUrl && !next.qrUrl) {
        setError(
          "The server answered but did not include a setup secret, so there is nothing to add to your authenticator app yet.",
        );
        return;
      }
      setEnrollment(next);
      setBackupCodes(next.backupCodes);
    } catch (err) {
      setError(errorText(err, "Could not start two-factor setup."));
    } finally {
      setBusy(false);
    }
  };

  const confirmEnroll = async () => {
    if (busy || code.replace(/\s+/g, "").length < 6) return;
    setBusy(true);
    setError("");
    try {
      const res = await verifyTwoFactor(code);
      if (res.backupCodes.length > 0) setBackupCodes(res.backupCodes);
      setEnrollment(null);
      setCode("");
      remember(true);
      setNotice(
        "Two-factor authentication is on. Signing in now also asks for a 6-digit code from your authenticator app.",
      );
    } catch (err) {
      setError(errorText(err, "That code did not verify. Check the time on your device and try the next code."));
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    if (busy || code.replace(/\s+/g, "").length < 6 || !password) {
      if (!password) setError("Enter your password to turn two-factor off.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await disableTwoFactor(code, password);
      setCode("");
      setPassword("");
      setBackupCodes([]);
      remember(false);
      setNotice("Two-factor authentication is off.");
    } catch (err) {
      setError(errorText(err, "Could not turn two-factor off. Check the code and try again."));
    } finally {
      setBusy(false);
    }
  };

  const copySecret = async () => {
    if (!enrollment?.secret) return;
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Add a 6-digit code from an authenticator app (such as Google
        Authenticator, Authy or 1Password) on top of your password.
        {enabledHint === true
          ? " It was turned on from this device."
          : enabledHint === false
            ? " It was turned off from this device."
            : " This device does not know yet whether it is on for your account; enrolling again replaces the old secret once you verify."}
      </p>
      {error && (
        <p role="alert" className={ERROR}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
          {notice}
        </p>
      )}

      {enrollment ? (
        <div className="space-y-3">
          <p className="text-sm leading-6 text-vk-text dark:text-vk-dark-text">
            1. Add this secret to your authenticator app
            {enrollment.qrUrl ? ", or scan the code below" : ""}. 2. Type
            the 6-digit code it shows to finish.
          </p>
          {enrollment.qrUrl && (
            // Server-provided QR image for the otpauth URI.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={enrollment.qrUrl}
              alt="QR code for two-factor setup"
              className="h-44 w-44 rounded-[14px] bg-white p-2"
            />
          )}
          {enrollment.secret && (
            <div className="rounded-[14px] border border-vk-border bg-vk-card-alt p-4 dark:border-vk-dark-border dark:bg-vk-dark-alt">
              <p className={NOTE}>Setup secret</p>
              <p className="mt-1 select-all break-all font-mono text-sm font-semibold tracking-wide text-vk-text dark:text-vk-dark-text">
                {enrollment.secret}
              </p>
              <button
                type="button"
                onClick={() => void copySecret()}
                className="dx-btn dx-btn-secondary mt-3 min-h-11 px-4 text-sm"
              >
                {copied ? "Copied" : "Copy secret"}
              </button>
            </div>
          )}
          {enrollment.otpauthUrl && (
            <a
              href={enrollment.otpauthUrl}
              className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
            >
              Open in authenticator app
            </a>
          )}
          <div>
            <label htmlFor="totp-verify-code" className="dx-label">
              6-digit code
            </label>
            <input
              id="totp-verify-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="123456"
              className="dx-input"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || code.replace(/\s+/g, "").length < 6}
              onClick={() => void confirmEnroll()}
              className="dx-btn dx-btn-primary min-h-11 px-4"
            >
              {busy ? "Verifying…" : "Verify and turn on"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setEnrollment(null);
                setCode("");
              }}
              className="dx-btn dx-btn-secondary min-h-11 px-4"
            >
              Cancel setup
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <label htmlFor="totp-enroll-password" className="dx-label">
              Your password
            </label>
            <input
              id="totp-enroll-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="dx-input"
            />
            <p className={`mt-1.5 ${NOTE}`}>
              Required to start setup and to turn two-factor off.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || !password}
            onClick={() => void startEnroll()}
            className="dx-btn dx-btn-primary min-h-11 px-4"
          >
          {busy
            ? "Starting…"
            : enabledHint
              ? "Set up a new authenticator"
              : "Set up two-factor authentication"}
          </button>
        </div>
      )}

      {backupCodes.length > 0 && (
        <div className="rounded-[14px] border border-vk-border bg-vk-card-alt p-4 dark:border-vk-dark-border dark:bg-vk-dark-alt">
          <p className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
            Backup codes
          </p>
          <p className={`mt-1 ${NOTE}`}>
            Save these somewhere safe. Each one works once if you lose
            your authenticator.
          </p>
          <ul className="mt-2 grid grid-cols-2 gap-1 font-mono text-sm text-vk-text dark:text-vk-dark-text">
            {backupCodes.map((backupCode) => (
              <li key={backupCode} className="select-all break-all">
                {backupCode}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-3 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
        <p className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
          Turn it off
        </p>
        <div>
          <label htmlFor="totp-disable-code" className="dx-label">
            Current 6-digit code
          </label>
          <input
            id="totp-disable-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="123456"
            className="dx-input"
          />
        </div>
        <div>
          <label htmlFor="totp-disable-password" className="dx-label">
            Your password
          </label>
          <input
            id="totp-disable-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="dx-input"
          />
        </div>
        <button
          type="button"
          disabled={busy || code.replace(/\s+/g, "").length < 6 || !password}
          onClick={() => void turnOff()}
          className="dx-btn min-h-11 border border-vk-error/40 bg-red-50 px-4 font-semibold text-vk-error dark:bg-red-950/40 dark:text-vk-error-light"
        >
          {busy ? "Working…" : "Turn off two-factor"}
        </button>
      </div>
    </div>
  );
}

// --- Content & privacy (device-local) ---------------------------------

function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-3">
      <span>
        <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
          {label}
        </span>
        <span className={`block ${NOTE}`}>{hint}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="dx-switch shrink-0"
        aria-label={label}
      />
    </label>
  );
}

export function ContentPrivacyPanel() {
  const prefs = useLocalPrefs();
  const [keyword, setKeyword] = useState("");
  const [syncNote, setSyncNote] = useState("");

  const update = (patch: Partial<LocalPrefs>) => {
    const next = setLocalPrefs(patch);
    if ("readReceipts" in patch || "presence" in patch) {
      void syncPrivacyPrefs(next).then((synced) =>
        setSyncNote(
          synced
            ? "Saved on this device and synced to your account."
            : "Saved on this device. The server does not sync this setting yet, so other devices keep their own choice.",
        ),
      );
    }
  };

  const addKeyword = () => {
    const clean = keyword.trim();
    if (!clean) return;
    if (
      prefs.mutedKeywords.some(
        (k) => k.toLowerCase() === clean.toLowerCase(),
      )
    ) {
      setKeyword("");
      return;
    }
    update({ mutedKeywords: [...prefs.mutedKeywords, clean].slice(0, 100) });
    setKeyword("");
  };

  return (
    <div>
      <div className="divide-y divide-vk-divider dark:divide-vk-dark-border">
        <SwitchRow
          label="Read receipts"
          hint="When off, opening a chat on this device does not tell the other person you read it. Unread counts may stay until you turn this back on."
          checked={prefs.readReceipts}
          onChange={(next) => update({ readReceipts: next })}
        />
        <SwitchRow
          label="Show my online status"
          hint="When off, online and last-seen are hidden from you on this device, and Dixlen asks the server to hide yours. The server still knows you are connected so it can deliver messages."
          checked={prefs.presence === "everyone"}
          onChange={(next) =>
            update({ presence: next ? "everyone" : "nobody" })
          }
        />
        <SwitchRow
          label="Autoplay videos"
          hint="Play muted videos automatically in the feed, reels and stories. Turning this off pauses them until you tap."
          checked={prefs.autoplayVideos}
          onChange={(next) => update({ autoplayVideos: next })}
        />
        <SwitchRow
          label="Blur media until tapped"
          hint="There is no sensitive-content flag on posts yet, so this blurs all post photos and videos on this device until you tap to reveal."
          checked={prefs.sensitiveMedia === "blur"}
          onChange={(next) =>
            update({ sensitiveMedia: next ? "blur" : "show" })
          }
        />
      </div>
      {syncNote && (
        <p role="status" className={`mt-2 ${NOTE}`}>
          {syncNote}
        </p>
      )}

      <div className="mt-5 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
        <h3 className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
          Muted words
        </h3>
        <p className={`mt-1 ${NOTE}`}>
          Posts containing these words or phrases are hidden from your
          feed on this device. Matching ignores capital letters.
        </p>
        <form
          className="mt-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addKeyword();
          }}
        >
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Word or phrase to mute"
            aria-label="Word or phrase to mute"
            maxLength={80}
            className="dx-input min-w-0 flex-1"
          />
          <button
            type="submit"
            disabled={!keyword.trim()}
            className="dx-btn dx-btn-primary min-h-11 shrink-0 px-4"
          >
            Mute
          </button>
        </form>
        {prefs.mutedKeywords.length > 0 ? (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Muted words">
            {prefs.mutedKeywords.map((word) => (
              <li key={word}>
                <button
                  type="button"
                  onClick={() =>
                    update({
                      mutedKeywords: prefs.mutedKeywords.filter(
                        (k) => k !== word,
                      ),
                    })
                  }
                  aria-label={`Unmute ${word}`}
                  title="Tap to unmute"
                  className="dx-chip min-h-11 px-3.5"
                >
                  {word} <span aria-hidden="true">×</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={`mt-2 ${NOTE}`}>No muted words yet.</p>
        )}
      </div>
    </div>
  );
}

export function AccessibilityPanel() {
  const [prefs, setPrefs] = useState({ motion: false, large: false, contrast: false });
  useEffect(() => {
    try { const raw = localStorage.getItem("dixlen-a11y"); if (raw) setPrefs(JSON.parse(raw)); } catch {}
  }, []);
  const apply = (next: typeof prefs) => {
    setPrefs(next);
    try { localStorage.setItem("dixlen-a11y", JSON.stringify(next)); } catch {}
    document.documentElement.classList.toggle("dx-reduced-motion", next.motion);
    document.documentElement.classList.toggle("dx-large-text", next.large);
    document.documentElement.classList.toggle("dx-high-contrast", next.contrast);
  };
  const rows: [keyof typeof prefs, string, string][] = [
    ["motion", "Reduce motion", "Calms animations on this device"],
    ["large", "Larger text", "Increases base text size on this device"],
    ["contrast", "Higher contrast", "Strengthens text contrast on this device"],
  ];
  return (
    <div className="space-y-1">
      {rows.map(([key, label, hint]) => (
        <label key={key} className="flex min-h-11 cursor-pointer items-center gap-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium">{label}</span>
            <span className={NOTE}>{hint}</span>
          </span>
          <input type="checkbox" checked={prefs[key]} onChange={(e) => apply({ ...prefs, [key]: e.target.checked })} className="h-5 w-5 shrink-0 accent-violet-600" />
        </label>
      ))}
    </div>
  );
}
