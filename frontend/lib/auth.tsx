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
import { DEMO_ME } from "./demo-data";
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
  register: (
    username: string,
    email: string,
    password: string,
  ) => Promise<void>;
  logout: () => void;
  refreshMe: () => Promise<void>;
  /** Real account on the Cloudflare test backend, when that mode is
      active. Null in demo mode even if a real session is stored. */
  realUser: RealUser | null;
  loginReal: (username: string, password: string) => Promise<void>;
  registerReal: (username: string, password: string) => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Demo mode: the preview starts signed out, exactly like the real
  // app — the login page is the entry, and signing in (any credentials)
  // signs in as Marina, the demo persona. The demo login page offers a
  // one-tap "Enter the demo" button for that. No token lookup, no /me
  // round-trip on mount; IS_DEMO is inlined at build time, so the normal
  // build keeps the exact behaviour below.
  //
  // LAZY INIT (demo only): a saved demo token is read synchronously
  // during render, so the first paint already knows the session — the
  // mount effect below is only a fallback/refresh and must never clear
  // it. This matters because child effects run before parent effects:
  // the Shell guard (child of this provider) fires before the restore
  // effect here would, and with loading=false + user=null on a fresh
  // mount it bounces a valid session to /login — on every hard
  // navigation the bounce repeats forever (the demo login loop).
  // `loading` therefore starts true in BOTH modes and only flips false
  // once the restore decision is made; the guard waits while it is
  // true and never redirects on a first render where auth is unknown.
  // The initializers return null on the server (no localStorage there),
  // and while loading is true the shell renders the same branded
  // loading state on server and client (logo + spinner + one line,
  // static markup, no client state), so there is no hydration
  // mismatch from the synchronously restored user.
  const [user, setUser] = useState<MeView | null>(() => {
    if (!IS_DEMO) return null;
    try {
      if (getAuthMode() === "real") return null;
      return localStorage.getItem(TOKEN_KEY) ? DEMO_ME : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState<string | null>(() => {
    if (!IS_DEMO) return null;
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);
  // Real session, restored synchronously like the demo one so the
  // first paint knows the mode. Active only when the stored mode is
  // "real" (or unset with a real token present); entering the demo
  // flips the mode without deleting the real session.
  const [realUser, setRealUser] = useState<RealUser | null>(() => {
    try {
      if (!getRealToken()) return null;
      return getAuthMode() === "demo" ? null : getStoredRealUser();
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
    // Demo mode: restore a demo sign-in across reloads — the demo token
    // in localStorage means Marina is signed in. Fresh visitors have no
    // token, so they start signed out at the login page. The session is
    // already restored synchronously by the lazy state initializers
    // above; this only re-asserts it and — critically — flips loading
    // false so the Shell guard can decide. It never clears a
    // synchronously-restored session.
    if (IS_DEMO) {
      const t = getAuthMode() === "real" ? null : localStorage.getItem(TOKEN_KEY);
      if (t) {
        setToken(t);
        setUser(DEMO_ME);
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
      // Demo mode: any credentials sign in as Marina (the preview has no
      // real accounts). The mock login returns the demo token.
      if (IS_DEMO) {
        const { token: t } = await api.login({ login: loginName, password });
        localStorage.setItem(TOKEN_KEY, t);
        writeCookieToken(t);
        localStorage.setItem(LAST_AUTH_KEY, "email");
        localStorage.setItem(AUTH_MODE_KEY, "demo");
        setRealUser(null);
        setToken(t);
        setUser(await api.me(t));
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
      await api.register({ username, email, password });
      // Register returns no token — sign in right away for a smooth start.
      await login(username, password);
    },
    [login],
  );

  const loginReal = useCallback(async (username: string, password: string) => {
    const { user: real } = await realLogin(username, password);
    setRealUser(real);
  }, []);

  const registerReal = useCallback(async (username: string, password: string) => {
    const { user: real } = await realRegister(username, password);
    setRealUser(real);
  }, []);

  const logout = useCallback(() => {
    clearSession();
  }, [clearSession]);

  const value = useMemo<AuthState>(() => {
    // In real mode the shell still needs a user for the login gate and
    // the account menu. The backend user has no profile fields yet, so
    // they are honest zeros/nulls, never invented demo numbers. Feed
    // and other pages keep showing demo content in this step; only
    // auth + messages are real, and the login/messages copy says so.
    const effectiveUser: MeView | null =
      user ??
      (realUser
        ? {
            id: realUser.id,
            username: realUser.username,
            display_name: realUser.display_name,
            bio: null,
            avatar_url: null,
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
