"use client";

// Password (+ TOTP when enabled) re-authentication for sensitive
// key changes: replacing the E2E public key and saving/deleting
// the key backup. The backend answers 401 reauth_required without
// these fields, so a stolen session token alone cannot swap the
// key future DMs encrypt to. Guest accounts have no password and
// are exempt server-side; the prompt resolves immediately for them.

import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../lib/auth";
import {
  isReauthRequired,
  type ReauthFields,
} from "../lib/real-api";
import { getTwoFactorStatus } from "../lib/settings-api";
import { useOverlayFocus } from "../lib/use-overlay-focus";

export interface ReauthPromptOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  /** Shown when a previous attempt was rejected. */
  error?: string;
}

type PromptFn = (
  options: ReauthPromptOptions,
) => Promise<ReauthFields | null>;

const ReauthContext = createContext<PromptFn | null>(null);

export function useReauthPrompt(): PromptFn {
  const prompt = useContext(ReauthContext);
  if (!prompt) throw new Error("useReauthPrompt must be inside <ReauthProvider>");
  return prompt;
}

/**
 * Prompt, run the action with the fields, and re-prompt (with an
 * honest error) when the server rejects them as reauth_required.
 * Resolves to the action result, or null when the user cancels.
 */
export async function withReauthRetry<T>(
  prompt: PromptFn,
  options: ReauthPromptOptions,
  action: (fields: ReauthFields) => Promise<T>,
): Promise<T | null> {
  let error: string | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const fields = await prompt({ ...options, error });
    if (!fields) return null;
    try {
      return await action(fields);
    } catch (err) {
      if (!isReauthRequired(err) || attempt === 2) throw err;
      error =
        "That password or two-factor code did not match. Check both and try again.";
    }
  }
  return null;
}

interface PendingPrompt extends ReauthPromptOptions {
  resolve: (fields: ReauthFields | null) => void;
}

export function ReauthProvider({ children }: { children: ReactNode }) {
  const { realUser } = useAuth();
  const [pending, setPending] = useState<PendingPrompt | null>(null);
  const pendingRef = useRef<PendingPrompt | null>(null);
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  // null = server did not say; show an optional code field then.
  const [totpEnabled, setTotpEnabled] = useState<boolean | null>(null);

  const prompt = useCallback<PromptFn>(
    (options) => {
      // Guests have no password; the backend exempts them.
      if (realUser?.is_guest) return Promise.resolve({});
      return new Promise<ReauthFields | null>((resolve) => {
        // A second prompt replaces the first (its caller cancels).
        pendingRef.current?.resolve(null);
        const next: PendingPrompt = { ...options, resolve };
        pendingRef.current = next;
        setPassword("");
        setTotpCode("");
        setTotpEnabled(null);
        setPending(next);
        getTwoFactorStatus()
          .then((enabled) => setTotpEnabled(enabled))
          .catch(() => setTotpEnabled(null));
      });
    },
    [realUser?.is_guest],
  );

  const close = useCallback((fields: ReauthFields | null) => {
    pendingRef.current?.resolve(fields);
    pendingRef.current = null;
    setPending(null);
    setPassword("");
    setTotpCode("");
  }, []);

  const panelRef = useOverlayFocus(pending !== null, () => close(null), {
    initial: "input",
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!password) return;
    if (totpEnabled && !totpCode.trim()) return;
    close({
      password,
      ...(totpCode.trim()
        ? { totp_code: totpCode.replace(/\s+/g, "") }
        : {}),
    });
  };

  return (
    <ReauthContext.Provider value={prompt}>
      {children}
      {pending &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-end justify-center bg-black/50 p-3 sm:items-center"
            role="presentation"
            onClick={() => close(null)}
          >
            <div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-label={pending.title}
              className="dx-card dx-sheet-up w-full max-w-md p-5"
              onClick={(e) => e.stopPropagation()}
            >
            <form onSubmit={submit}>
              <h2 className="text-lg font-bold text-vk-text dark:text-vk-dark-text">
                {pending.title}
              </h2>
              <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                {pending.description}
              </p>
              {pending.error && (
                <p
                  role="alert"
                  className="mt-3 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light"
                >
                  {pending.error}
                </p>
              )}
              <div className="mt-4 space-y-3">
                <div>
                  <label htmlFor="reauth-password" className="dx-label">
                    Account password
                  </label>
                  <input
                    id="reauth-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="dx-input"
                  />
                </div>
                {totpEnabled !== false && (
                  <div>
                    <label htmlFor="reauth-totp" className="dx-label">
                      Two-factor code{totpEnabled ? "" : " (if enabled)"}
                    </label>
                    <input
                      id="reauth-totp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="6-digit code"
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      className="dx-input"
                    />
                  </div>
                )}
              </div>
              <div className="mt-5 flex gap-2">
                <button
                  type="button"
                  onClick={() => close(null)}
                  className="dx-btn dx-btn-secondary min-h-11 flex-1 px-4"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    !password || Boolean(totpEnabled && !totpCode.trim())
                  }
                  className="dx-btn dx-btn-primary min-h-11 flex-1 px-4"
                >
                  {pending.confirmLabel ?? "Confirm"}
                </button>
              </div>
            </form>
            </div>
          </div>,
          document.body,
        )}
    </ReauthContext.Provider>
  );
}
