"use client";

// Account activity (audit batch B): the signed-in user's own audit
// log from GET /me/audit-log, rendered at the foot of Settings.
// Honest states only: loading, not-available-yet (backend endpoint
// missing), empty, error with retry, and the real entries. Action
// strings are humanized for display but never invented: an unknown
// action shows as its raw words, not a guessed label.

import { useCallback, useEffect, useState } from "react";
import {
  listMyAuditLog,
  type AuditLogEntry,
} from "../lib/settings-api";

const ACTION_LABELS: Record<string, string> = {
  "auth.login": "Signed in",
  "auth.logout": "Signed out",
  "auth.register": "Account created",
  "auth.password_change": "Password changed",
  "auth.password_reset": "Password reset with recovery code",
  "auth.recovery_code": "New recovery code generated",
  "auth.recovery_code_regenerated": "New recovery code generated",
  "me.privacy_change": "Privacy setting changed",
  "me.export": "Data export downloaded",
  "me.delete": "Account deletion requested",
  "key_backup.saved": "Encrypted key backup saved",
  "key_backup.restored": "Encrypted key backup restored",
};

function humanizeAction(action: string): string {
  const known = ACTION_LABELS[action];
  if (known) return known;
  const words = action.replace(/[._-]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "Account event";
}

function formatWhen(at: number | null): string {
  if (at === null) return "Time not recorded";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(at));
}

export function AuditLog() {
  const [entries, setEntries] = useState<AuditLogEntry[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (retry = false) => {
    // Initial mount already starts in the loading state; only a
    // manual retry flips state synchronously (lint: no sync
    // setState in effects).
    if (retry) {
      setLoading(true);
      setError("");
    }
    try {
      const result = await listMyAuditLog();
      if (result === null) {
        setUnavailable(true);
        setEntries(null);
      } else {
        setUnavailable(false);
        setEntries(result);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load your account activity.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount; load() owns its loading state
    void load();
  }, [load]);

  return (
    <section aria-label="Account activity" className="mt-6">
      <h2 className="px-1 pb-1 text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
        Account activity
      </h2>
      <div className="overflow-hidden rounded-[14px] border border-vk-divider bg-white px-4 py-3 dark:border-vk-dark-border dark:bg-vk-dark-card">
        <p className="text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
          Security events on your account, newest first. If you see
          something you do not recognize, change your password and
          generate a fresh recovery code.
        </p>
        {loading ? (
          <p role="status" className="py-4 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            Loading account activity…
          </p>
        ) : error ? (
          <div className="py-4">
            <p role="alert" className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
              {error}
            </p>
            <button
              type="button"
              onClick={() => void load(true)}
              className="dx-btn dx-btn-secondary mt-3 min-h-11 px-4"
            >
              Try again
            </button>
          </div>
        ) : unavailable ? (
          <p className="py-4 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            Account activity is not available on the server yet. It
            will appear here once it is; nothing is being hidden from
            you in the meantime.
          </p>
        ) : entries && entries.length === 0 ? (
          <p className="py-4 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            No account events recorded yet.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-vk-divider dark:divide-vk-dark-border">
            {(entries ?? []).map((entry) => (
              <li key={entry.id} className="py-3">
                <p className="text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                  {humanizeAction(entry.action)}
                </p>
                <p className="mt-0.5 break-words text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                  {formatWhen(entry.at)}
                  {entry.ip ? ` · IP ${entry.ip}` : ""}
                  {entry.detail ? ` · ${entry.detail}` : ""}
                </p>
                {entry.userAgent && (
                  <p className="mt-0.5 break-words text-[12px] leading-5 text-vk-text-alt2 dark:text-vk-dark-muted2">
                    {entry.userAgent}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
