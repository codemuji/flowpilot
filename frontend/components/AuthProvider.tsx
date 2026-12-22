"use client";

import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api, ApiResult } from "@/lib/api";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
}

interface AuthContextValue {
  user: SessionUser | null;
  accessToken: string | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signup: (
    name: string,
    email: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  /**
   * Authenticated API call: attaches the Bearer token, and on a 401 does
   * ONE refresh attempt + retry. If that also fails the session is dead —
   * user state is cleared and we redirect to /login. No refresh loops.
   */
  apiAuth: <T = Record<string, unknown>>(
    path: string,
    options?: RequestInit
  ) => Promise<ApiResult<T>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  // Refs so apiAuth always sees the freshest token/user without re-creating.
  const tokenRef = useRef<string | null>(null);
  const userRef = useRef<SessionUser | null>(null);
  const refreshingRef = useRef(false);

  // Refs mirror state for apiAuth's event-handler reads — synced in an
  // effect, never written during render (react-hooks/refs rule).
  useEffect(() => {
    tokenRef.current = accessToken;
    userRef.current = user;
  }, [accessToken, user]);

  async function doRefresh(): Promise<string | null> {
    if (refreshingRef.current) return tokenRef.current; // dedupe concurrent 401s
    refreshingRef.current = true;
    try {
      const r = await api<{ accessToken: string }>("/auth/refresh", { method: "POST" });
      if (r.ok) {
        setAccessToken(r.data.accessToken);
        tokenRef.current = r.data.accessToken;
        return r.data.accessToken;
      }
      return null;
    } finally {
      refreshingRef.current = false;
    }
  }

  function forceLogout() {
    setUser(null);
    setAccessToken(null);
    tokenRef.current = null;
    userRef.current = null;
    router.replace("/login");
  }

  useEffect(() => {
    // Silent session restore: the httpOnly refresh cookie lets us mint a
    // new access token without the user re-logging in.
    (async () => {
      const token = await doRefresh();
      if (token) {
        const me = await api<SessionUser>("/auth/me", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (me.ok) setUser(me.data);
        else forceLogout();
      }
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function apiAuth<T = Record<string, unknown>>(
    path: string,
    options: RequestInit = {}
  ): Promise<ApiResult<T>> {
    const call = (token: string | null) =>
      api<T>(path, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(options.headers || {}),
        },
      });

    let res = await call(tokenRef.current);
    if (res.status === 401 && userRef.current) {
      // Access token expired — exactly one refresh attempt, then retry once.
      const fresh = await doRefresh();
      if (fresh) {
        res = await call(fresh);
        if (res.status === 401) forceLogout();
      } else {
        forceLogout();
      }
    }
    return res;
  }

  async function login(email: string, password: string) {
    const r = await api<{ user: SessionUser; accessToken: string }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    if (!r.ok) return { ok: false, error: (r.data as { error?: string }).error || "Login failed" };
    setUser(r.data.user);
    setAccessToken(r.data.accessToken);
    tokenRef.current = r.data.accessToken;
    userRef.current = r.data.user;
    return { ok: true };
  }

  async function signup(name: string, email: string, password: string) {
    const r = await api<{ user: SessionUser; accessToken: string }>("/auth/signup", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    if (!r.ok) return { ok: false, error: (r.data as { error?: string }).error || "Signup failed" };
    setUser(r.data.user);
    setAccessToken(r.data.accessToken);
    tokenRef.current = r.data.accessToken;
    userRef.current = r.data.user;
    return { ok: true };
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    setUser(null);
    setAccessToken(null);
    tokenRef.current = null;
    userRef.current = null;
  }

  return (
    <AuthContext.Provider value={{ user, accessToken, ready, login, signup, logout, apiAuth }}>
      {children}
    </AuthContext.Provider>
  );
}
