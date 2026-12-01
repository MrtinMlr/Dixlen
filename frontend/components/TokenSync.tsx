"use client";

import { useEffect } from "react";

// Mirrors the server-set (httpOnly) session cookie into localStorage on
// first paint after a server-action login, so the existing
// localStorage-based API client keeps working. The token is the user's
// own session token, delivered to their own browser — the same exposure
// as the localStorage token the client login already stores. Runs once;
// after the first mirror, AuthProvider owns the session.
export function TokenSync({ serverToken }: { serverToken: string | null }) {
  useEffect(() => {
    if (!serverToken) return;
    try {
      if (!localStorage.getItem("dixlen_token")) {
        localStorage.setItem("dixlen_token", serverToken);
      }
    } catch {
      /* storage unavailable — the cookie still gates / */
    }
  }, [serverToken]);
  return null;
}
