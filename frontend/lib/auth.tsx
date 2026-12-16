"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api, ApiError, type MeView } from "./api";
import { IS_DEMO } from "./demo";
import {
  AUTH_MODE_KEY,
  clearRealSession,
  getAuthMode,
  getRealToken,
  getStoredRealUser,
  TotpChallengeError,
  realGuestLogin,
  realLogin,
  realLoginTotp,
  realLogout,
  realMe,
  storeRealSession,
  realRegister,
  type RealUser,
} from "./real-api";

const TOKEN_KEY = "dixlen_token";
export const LAST_AUTH_KEY = "dixlen_last_auth_method";

function readCookieToken(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/(?:^|;\s*)dixlen_token=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function writeCookieToken(token: string | null) {
  if (typeof document === "undefined") return;
  // Secure wherever the page itself is https (production), so the
  // mirror cookie is never sent over plain http; omitted only on
  // http://localhost dev, where Secure would drop the cookie.
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = token
    ? `dixlen_token=${encodeURIComponent(token)}; path=/; max-age=${60 * 60 * 24 * 30}; SameSite=Lax${secure}`
    : `dixlen_token=; path=/; max-age=0; SameSite=Lax${secure}`;
}

interface AuthState {
  user: MeView | null;
  token: string | null;
  loading: boolean;
  login: (login: string, password: string, totpCode?: string) => Promise<void>;
  /** Resolves to the one-time recovery code, when the server sent one. */
  register: (
    username: string,
    email: string,
    password: string,
    ageConfirmed: boolean,
  ) => Promise<string | null>;
  logout: () => void;
  refreshMe: () => Promise<void>;
  /** Real account on the Cloudflare test backend, when signed in. */
  realUser: RealUser | null;
  loginReal: (username: string, password: string, totpCode?: string) => Promise<void>;
  /** Answer a requires_totp login challenge. */
  loginTotp: (challengeToken: string, code: string) => Promise<void>;
  loginGuest: () => Promise<void>;
  /** Resolves to the one-time recovery code, when the server sent one. */
  registerReal: (
    username: string,
    password: string,
    ageConfirmed: boolean,
  ) => Promise<string | null>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // No demo account entry (Martin, 2026-12-12): "Enter as Marina" is
  // gone entirely. The only way in is a real account; signed-out
  // always lands on the login page. A leftover demo session from
  // before (dixlen_token + auth mode "demo") is cleared/ignored
  // gracefully below, and a stored real session is never touched by
  // that cleanup — if one exists it simply becomes the session.
  // `loading` starts true so the Shell guard waits for the restore
  // decision instead of bouncing a valid session to /login.
  const [user, setUser] = useState<MeView | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Real session is restored in the effect below, NOT in the state
  // initializer: reading localStorage during the first client render
  // disagrees with the static-export HTML (hydration), and React
  // recovering from that mismatch could drop the restored user while
  // `loading` still flipped false — the intermittent "reload of
  // /groups bounces to /login" race. `loading` stays true until the
  // restore below has a definitive answer, so the Shell guard can
  // never redirect before auth is resolved.
  const [realUser, setRealUser] = useState<RealUser | null>(null);

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    writeCookieToken(null);
    setToken(null);
    setUser(null);
    clearRealSession();
    // Multi-account: signing out of one activates the next saved
    // account instead of dropping to the login page.
    setRealUser(getStoredRealUser());
  }, []);

  const refreshMe = useCallback(async () => {
    const t = localStorage.getItem(TOKEN_KEY);
    if (!t) {
      setUser(null);
      return;
    }
    try {
      const me = await api.me(t);
      setUser(me);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) clearSession();
      throw err;
    }
  }, [clearSession]);

  useEffect(() => {
    // Static-export build: there is no demo session to restore any
    // more. Clear the legacy one, keep the real session (restored
    // synchronously above), and flip loading false so the Shell
    // guard can decide: real user in, everyone else to /login.
    if (IS_DEMO) {
      // Clear the legacy demo (Marina) session; keep any real one.
      try {
        localStorage.removeItem(TOKEN_KEY);
        writeCookieToken(null);
        if (getAuthMode() === "demo") {
          if (getRealToken()) localStorage.setItem(AUTH_MODE_KEY, "real");
          else localStorage.removeItem(AUTH_MODE_KEY);
        }
      } catch {
        /* storage unavailable; nothing to clear */
      }
      const realToken = getRealToken();
      if (!realToken) {
        setRealUser(null);
        setLoading(false);
        return;
      }
      const stored = getStoredRealUser();
      if (!stored) {
        // Expired guest (or partially cleared storage): if the
        // stored user record says the guest session ended, clear
        // the dead token instead of resolving it against /me.
        try {
          const raw = localStorage.getItem("dixlen_real_user");
          const parsed = raw ? (JSON.parse(raw) as RealUser) : null;
          if (parsed?.is_guest && typeof parsed.guest_expires_at === "number" && parsed.guest_expires_at <= Date.now()) {
            clearSession();
            setLoading(false);
            return;
          }
        } catch { /* fall through to /me resolve */ }
      }
      if (stored) {
        setRealUser(stored);
        setLoading(false);
        // Background revalidation (audit-6, random logout): a
        // transient /me failure (network, 5xx, deploy blip) must
        // NEVER clear the session. Only a definitive 401, confirmed
        // on a second attempt and still for the same token, ends it.
        let cancelled = false;
        let timer = 0;
        const revalidate = async (attempt: number) => {
          try {
            const me = await realMe();
            if (cancelled || getRealToken() !== realToken) return;
            storeRealSession(realToken, me);
            setRealUser(me);
          } catch (err) {
            if (cancelled || getRealToken() !== realToken) return;
            const status = (err as { status?: unknown })?.status;
            if (status === 401 && attempt >= 1) {
              clearSession();
              return;
            }
            if (attempt < 2) {
              timer = window.setTimeout(() => void revalidate(attempt + 1), 4000);
            }
            // Otherwise keep the stored session; a later load retries.
          }
        };
        void revalidate(0);
        return () => {
          cancelled = true;
          window.clearTimeout(timer);
        };
      }
      // Token without a stored user (partially cleared storage, an
      // older build): the session may still be valid, so resolve it
      // against /me instead of treating the user as signed out.
      // Only a definitive 401 ends the session; transient failures
      // keep `loading` true and retry, so no redirect can fire on a
      // flaky network.
      let cancelled = false;
      let timer = 0;
      // Bounded retries (5 tries, ~20s): a flaky network must not
      // hammer GET /me forever or park the user on the splash.
      // After the cap the token is kept and loading settles, so
      // the shell can route to login and a later load can retry.
      const resolve = async (attempt = 0) => {
        try {
          const me = await realMe();
          if (cancelled) return;
          storeRealSession(realToken, me);
          setRealUser(me);
          setLoading(false);
        } catch (err) {
          if (cancelled) return;
          const status = (err as { status?: unknown })?.status;
          if (status === 401) {
            clearSession();
            setLoading(false);
            return;
          }
          if (attempt >= 4) {
            setLoading(false);
            return;
          }
          timer = window.setTimeout(() => void resolve(attempt + 1), 4000);
        }
      };
      void resolve();
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }
    // If localStorage was cleared but the plain cookie mirror from a
    // client-side login is still there, restore the token from it. (The
    // httpOnly cookie from a server-action login is mirrored by
    // <TokenSync> in the layout instead — JS cannot read httpOnly
    // cookies.)
    const cookieToken = readCookieToken();
    const t = localStorage.getItem(TOKEN_KEY) ?? cookieToken;
    if (!t) {
      setLoading(false);
      return;
    }
    if (!localStorage.getItem(TOKEN_KEY) && cookieToken) {
      localStorage.setItem(TOKEN_KEY, cookieToken);
    }
    setToken(t);
    // A slow/flaky tunnel must never log a valid user out: only a 401
    // clears the session. Any other failure (network / 5xx) retries once
    // after 1.5s; if it still fails, keep the token and stay signed out
    // in the UI (user null) until the next refresh.
    let cancelled = false;
    (async () => {
      try {
        setUser(await api.me(t));
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          if (!cancelled) clearSession();
          return;
        }
        await new Promise((r) => setTimeout(r, 1500));
        if (cancelled) return;
        try {
          setUser(await api.me(t));
        } catch (err2) {
          if (err2 instanceof ApiError && err2.status === 401) {
            clearSession();
          } else {
            // Keep the token; a later refresh can still succeed.
            setUser(null);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clearSession]);

  const login = useCallback(
    async (loginName: string, password: string, totpCode?: string) => {
      // Static-export build: sign-in is the real account backend.
      // There is no demo persona to fall back to.
      if (IS_DEMO) {
        const { user: real } = await realLogin(loginName, password, totpCode);
        localStorage.setItem(LAST_AUTH_KEY, "email");
        setRealUser(real);
        return;
      }
      const code = totpCode?.replace(/\s+/g, "");
      const res = await api.login({
        login: loginName,
        password,
        ...(code ? { totp_code: code } : {}),
      });
      if (res.requires_totp && res.challenge_token) {
        throw new TotpChallengeError(res.challenge_token);
      }
      if (!res.token) throw new Error("Sign-in did not complete. Try again.");
      const t = res.token;
      localStorage.setItem(TOKEN_KEY, t);
      // Plain cookie mirror so the server-side login gate on / sees
      // client-side logins too (the server action sets an httpOnly one).
      writeCookieToken(t);
      localStorage.setItem(LAST_AUTH_KEY, "email");
      setToken(t);
      const me = await api.me(t);
      setUser(me);
    },
    [],
  );

  const register = useCallback(
    async (username: string, email: string, password: string, ageConfirmed: boolean) => {
      if (IS_DEMO) {
        const { user: real, recovery_code } = await realRegister(username, password, ageConfirmed);
        setRealUser(real);
        return recovery_code ?? null;
      }
      const { recovery_code } = await api.register({
        username, email, password, age_confirmed: ageConfirmed,
      });
      // Register returns no token — sign in right away for a smooth start.
      await login(username, password);
      return recovery_code ?? null;
    },
    [login],
  );

  const loginReal = useCallback(async (username: string, password: string, totpCode?: string) => {
    const { user: real } = await realLogin(username, password, totpCode);
    setRealUser(real);
  }, []);

  const loginGuest = useCallback(async () => {
    const { user: real } = await realGuestLogin();
    setRealUser(real);
  }, []);

  const registerReal = useCallback(async (username: string, password: string, ageConfirmed: boolean) => {
    const { user: real, recovery_code } = await realRegister(username, password, ageConfirmed);
    setRealUser(real);
    return recovery_code ?? null;
  }, []);

  const loginTotp = useCallback(
    async (challengeToken: string, code: string) => {
      if (IS_DEMO) {
        const { user: real } = await realLoginTotp(challengeToken, code);
        localStorage.setItem(LAST_AUTH_KEY, "email");
        setRealUser(real);
        return;
      }
      const res = await api.loginTotp({
        challenge_token: challengeToken,
        code: code.replace(/\s+/g, ""),
      });
      localStorage.setItem(TOKEN_KEY, res.token);
      writeCookieToken(res.token);
      localStorage.setItem(LAST_AUTH_KEY, "email");
      setToken(res.token);
      const me = await api.me(res.token);
      setUser(me);
    },
    [],
  );

  const logout = useCallback(() => {
    // Revoke the refresh token server-side, then clear locally
    // regardless of the network result.
    void realLogout();
    clearSession();
  }, [clearSession]);

  const value = useMemo<AuthState>(() => {
    // The shell needs a user for the login gate and the account
    // menu. The backend user has no profile fields yet, so they are
    // honest zeros/nulls, never invented demo numbers. Demo-labelled
    // content may still appear in feed/explore for real users.
    const effectiveUser: MeView | null =
      user ??
      (realUser
        ? {
            id: realUser.id,
            username: realUser.username,
            display_name: realUser.display_name,
            bio: null,
            avatar_url: realUser.avatar_url ?? null,
            cover_url: null,
            location: null,
            website: null,
            points: 0,
            followers_count: 0,
            following_count: 0,
            posts_count: 0,
            created_at: new Date(realUser.created_at).toISOString(),
            email: "",
          }
        : null);
    return {
      user: effectiveUser,
      token,
      loading,
      login,
      register,
      logout,
      refreshMe,
      realUser,
      loginReal,
      loginGuest,
      loginTotp,
      registerReal,
    };
  }, [user, token, loading, login, register, logout, refreshMe, realUser, loginReal,
      loginGuest, loginTotp, registerReal]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
