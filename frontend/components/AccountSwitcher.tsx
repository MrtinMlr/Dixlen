"use client";

// Account switcher (Martin, 2026-12-16): tapping the username on
// your profile (or messages) opens this sheet instead of a menu.
// Saved accounts switch for real — each keeps its own access +
// rotating refresh token on this device — and Add account can log
// in to an existing account or create a brand-new real one without
// signing the current account out.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Avatar } from "./Avatar";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import { SheetHandle, useDraggableSheet } from "./DraggableSheet";
import {
  TotpChallengeError,
  clearAllSavedAccounts,
  getSavedAccounts,
  getStoredRealUser,
  realLogin,
  realLoginTotp,
  realRegister,
  removeSavedAccount,
  revokeSavedAccount,
  switchToSavedAccount,
  type SavedAccount,
} from "../lib/real-api";

function appPath(path: string) {
  const base = window.location.pathname.startsWith("/Dixlen") ? "/Dixlen" : "";
  return `${base}${path}`;
}
function goToProfile(username: string) {
  // Full navigation: every surface re-reads the active session,
  // E2E keys and caches for the new account. No half-switched UI.
  window.location.assign(appPath(`/@${encodeURIComponent(username)}`));
}

export function AccountSwitcher({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [mode, setMode] = useState<"list" | "login" | "register">("list");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [challenge, setChallenge] = useState<string | null>(null);
  const [ageOk, setAgeOk] = useState(false);
  const [recovery, setRecovery] = useState<string | null>(null);
  const [recoverySaved, setRecoverySaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panelRef = useOverlayFocus(open, onClose, { mode: "modal" });
  const drag = useDraggableSheet(onClose);
  const activeId = getStoredRealUser()?.id;
  const activeUser = getStoredRealUser();

  useEffect(() => {
    if (open) {
      setAccounts(getSavedAccounts());
      setMode("list");
      setError("");
      setRecovery(null);
      setRecoverySaved(false);
      setChallenge(null);
      setPassword("");
      setTotp("");
    }
  }, [open]);

  if (!open) return null;

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (challenge) {
        const { user } = await realLoginTotp(challenge, totp);
        goToProfile(user.username);
        return;
      }
      if (mode === "register") {
        if (!ageOk) throw new Error("Confirm you are 13 or older and accept the Terms and Privacy Policy.");
        const res = await realRegister(username, password, ageOk);
        if (res.recovery_code) {
          setRecovery(res.recovery_code);
          setBusy(false);
          return;
        }
        goToProfile(res.user.username);
        return;
      }
      const { user } = await realLogin(username, password);
      goToProfile(user.username);
    } catch (err) {
      if (err instanceof TotpChallengeError) {
        setChallenge(err.challengeToken);
        setError("");
      } else {
        setError(err instanceof Error ? err.message : "Could not sign in. Try again.");
      }
      setBusy(false);
    }
  };

  const signOutOne = async (a: SavedAccount) => {
    setBusy(true);
    await revokeSavedAccount(a);
    const next = removeSavedAccount(a.user.id);
    setBusy(false);
    if (a.user.id === activeId) {
      if (next) goToProfile(next.user.username);
      else window.location.assign(appPath("/login"));
    } else {
      setAccounts(getSavedAccounts());
    }
  };

  const signOutAll = async () => {
    setBusy(true);
    await Promise.all(accounts.map(revokeSavedAccount));
    clearAllSavedAccounts();
    window.location.assign(appPath("/login"));
  };

  const inputCls =
    "min-h-11 w-full rounded-xl border border-vk-divider bg-vk-highlight px-3.5 text-[15px] text-vk-text outline-none focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text";

  // Portal: the mobile header uses backdrop-filter, which makes it
  // the containing block for fixed descendants and flung this sheet
  // to the top of the screen (Martin, 2026-12-16).
  return createPortal(
    <div className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label="Switch account">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" />
      <div ref={panelRef} tabIndex={-1} style={drag.sheetStyle} className="dx-sheet-up relative max-h-[88dvh] w-full overflow-y-auto rounded-t-3xl bg-vk-bg p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] outline-none dark:bg-vk-dark-bg sm:max-w-[440px] sm:rounded-3xl">
        <SheetHandle {...drag.handleProps} className="-mt-2 mb-1 sm:hidden" />
        <h2 className="text-center text-[17px] font-bold text-vk-text dark:text-vk-dark-text">Switch account</h2>

        {recovery ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm leading-6 text-vk-text dark:text-vk-dark-text">
              Account created. Save this recovery code now — it is shown once and is the only way back in if you forget your password.
            </p>
            <p className="break-all rounded-xl bg-vk-highlight px-4 py-3 text-center font-mono text-[15px] font-bold text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">{recovery}</p>
            <button type="button" onClick={() => void navigator.clipboard?.writeText(recovery)} className="dx-btn dx-btn-secondary min-h-11 w-full">Copy code</button>
            <label className="flex min-h-11 items-center gap-2.5 text-sm text-vk-text dark:text-vk-dark-text">
              <input type="checkbox" checked={recoverySaved} onChange={(e) => setRecoverySaved(e.target.checked)} className="h-5 w-5 accent-[#615dfa]" />
              I saved my recovery code
            </label>
            <button type="button" disabled={!recoverySaved} onClick={() => goToProfile(username.trim().toLowerCase())} className="dx-btn dx-btn-primary min-h-11 w-full disabled:opacity-50">
              Continue
            </button>
          </div>
        ) : mode === "list" ? (
          <>
            <div className="mt-4 overflow-hidden rounded-2xl border border-vk-divider dark:border-vk-dark-border">
              {activeUser?.is_guest && (
                <div className="flex min-h-14 items-center gap-3 px-4 py-2.5">
                  <Avatar username={activeUser.username} displayName={activeUser.display_name} avatarUrl={activeUser.avatar_url} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">@{activeUser.username}</span>
                    <span className="block text-xs text-vk-text-alt dark:text-vk-dark-muted">Guest account</span>
                  </span>
                  <span aria-label="Current account" className="flex h-6 w-6 items-center justify-center rounded-full bg-vk-violet text-sm font-bold text-white">✓</span>
                </div>
              )}
              {accounts.map((a) => {
                const current = a.user.id === activeId;
                return (
                  <div key={a.user.id} className="flex min-h-14 items-center gap-1 border-t border-vk-divider first:border-t-0 dark:border-vk-dark-border">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => { if (!current) { switchToSavedAccount(a.user.id); goToProfile(a.user.username); } }}
                      aria-current={current ? "true" : undefined}
                      className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left"
                    >
                      <Avatar username={a.user.username} displayName={a.user.display_name} avatarUrl={a.user.avatar_url} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">@{a.user.username}</span>
                        {a.user.display_name && a.user.display_name !== a.user.username && (
                          <span className="block truncate text-xs text-vk-text-alt dark:text-vk-dark-muted">{a.user.display_name}</span>
                        )}
                      </span>
                      {current && <span aria-label="Current account" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-vk-violet text-sm font-bold text-white">✓</span>}
                    </button>
                    <button type="button" disabled={busy} onClick={() => void signOutOne(a)} aria-label={`Log out @${a.user.username}`} className="mr-2 min-h-11 shrink-0 rounded-full px-2.5 text-[13px] font-semibold text-vk-red dark:text-vk-error-light">
                      Log out
                    </button>
                  </div>
                );
              })}
              <button type="button" onClick={() => setMode("login")} className="flex min-h-14 w-full items-center gap-3 border-t border-vk-divider px-4 py-2.5 text-left dark:border-vk-dark-border">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-vk-violet-soft text-2xl font-light text-vk-violet-ink dark:bg-vk-violet/20 dark:text-vk-violet-light">+</span>
                <span className="text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">Add account</span>
              </button>
            </div>
            {accounts.length > 1 && (
              <button type="button" disabled={busy} onClick={() => void signOutAll()} className="dx-btn dx-btn-secondary mt-3 min-h-11 w-full font-semibold text-vk-red dark:text-vk-error-light">
                Log out of all accounts
              </button>
            )}
            <p className="mt-3 text-center text-xs leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Accounts stay signed in on this device until you log them out.
            </p>
          </>
        ) : (
          <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <div className="grid grid-cols-2 gap-1 rounded-full bg-vk-highlight p-1 dark:bg-vk-dark-alt" role="tablist" aria-label="Add account">
              {(["login", "register"] as const).map((m) => (
                <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setChallenge(null); setError(""); }} className={`min-h-11 rounded-full text-sm font-bold ${mode === m ? "bg-vk-bg text-vk-text shadow-sm dark:bg-vk-dark-card dark:text-vk-dark-text" : "text-vk-text-alt dark:text-vk-dark-muted"}`}>
                  {m === "login" ? "Log in" : "Create account"}
                </button>
              ))}
            </div>
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" autoComplete="username" autoCapitalize="none" required className={inputCls} />
            <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} required className={inputCls} />
            {challenge && (
              <input value={totp} onChange={(e) => setTotp(e.target.value)} placeholder="6-digit code" inputMode="numeric" autoComplete="one-time-code" required className={inputCls} />
            )}
            {mode === "register" && (
              <label className="flex min-h-11 items-center gap-2.5 text-sm leading-5 text-vk-text dark:text-vk-dark-text">
                <input type="checkbox" checked={ageOk} onChange={(e) => setAgeOk(e.target.checked)} className="h-5 w-5 shrink-0 accent-[#615dfa]" />
                I am 13 or older and accept the Terms and Privacy Policy
              </label>
            )}
            {error && <p role="alert" className="text-sm font-semibold text-vk-error dark:text-vk-error-light">{error}</p>}
            <button type="submit" disabled={busy} aria-busy={busy} className="dx-btn dx-btn-primary min-h-11 w-full disabled:opacity-60">
              {busy ? "Please wait…" : challenge ? "Verify" : mode === "register" ? "Create account" : "Log in"}
            </button>
            <button type="button" onClick={() => setMode("list")} className="dx-btn dx-btn-secondary min-h-11 w-full">Back</button>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
