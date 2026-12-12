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
  realLogin,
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
  document.cookie = token
    ? `dixlen_token=${encodeURIComponent(token)}; path=/; max-age=${60 * 60 * 24 * 30}; SameSite=Lax`
    : "dixlen_token=; path=/; max-age=0; SameSite=Lax";
}

interface AuthState {
  user: MeView | null;
  token: string | null;
  loading: boolean;
  login: (login: string, password: string) => Promise<void>;
  /** Resolves to the one-time recovery code, when the server sent one. */
  register: (
    username: string,
    email: string,
    password: string,
  ) => Promise<string | null>;
  logout: () => void;
  refreshMe: () => Promise<void>;
  /** Real account on the Cloudflare test backend, when signed in. */
  realUser: RealUser | null;
  loginReal: (username: string, password: string) => Promise<void>;
  /** Resolves to the one-time recovery code, when the server sent one. */
  registerReal: (username: string, password: string) => Promise<string | null>;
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
  // Real session, restored synchronously so the first paint knows
  // the mode. A legacy "demo" mode flag no longer hides it.
  const [realUser, setRealUser] = useState<RealUser | null>(() => {
    try {
      if (!getRealToken()) return null;
      return getStoredRealUser();
    } catch {
      return null;
    }
  });

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    writeCookieToken(null);
    setToken(null);
    setUser(null);
    clearRealSession();
    setRealUser(null);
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
      setLoading(false);
      return;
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
    async (loginName: string, password: string) => {
      // Static-export build: sign-in is the real account backend.
      // There is no demo persona to fall back to.
      if (IS_DEMO) {
        const { user: real } = await realLogin(loginName, password);
        localStorage.setItem(LAST_AUTH_KEY, "email");
        setRealUser(real);
        return;
      }
      const { token: t } = await api.login({ login: loginName, password });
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
    async (username: string, email: string, password: string) => {
      if (IS_DEMO) {
        const { user: real, recovery_code } = await realRegister(username, password);
        setRealUser(real);
        return recovery_code ?? null;
      }
      const { recovery_code } = await api.register({ username, email, password });
      // Register returns no token — sign in right away for a smooth start.
      await login(username, password);
      return recovery_code ?? null;
    },
    [login],
  );

  const loginReal = useCallback(async (username: string, password: string) => {
    const { user: real } = await realLogin(username, password);
    setRealUser(real);
  }, []);

  const registerReal = useCallback(async (username: string, password: string) => {
    const { user: real, recovery_code } = await realRegister(username, password);
    setRealUser(real);
    return recovery_code ?? null;
  }, []);

  const logout = useCallback(() => {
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
      registerReal,
    };
  }, [user, token, loading, login, register, logout, refreshMe, realUser, loginReal, registerReal]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
