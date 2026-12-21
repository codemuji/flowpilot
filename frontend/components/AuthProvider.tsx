"use client";

import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { api } from "@/lib/api";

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
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Silent session restore: the httpOnly refresh cookie lets us mint a
    // new access token without the user re-logging in.
    (async () => {
      const r = await api<{ accessToken: string }>("/auth/refresh", { method: "POST" });
      if (r.ok) {
        setAccessToken(r.data.accessToken);
        const me = await api<SessionUser>("/auth/me", {
          headers: { Authorization: `Bearer ${r.data.accessToken}` },
        });
        if (me.ok) setUser(me.data);
      }
      setReady(true);
    })();
  }, []);

  async function login(email: string, password: string) {
    const r = await api<{ user: SessionUser; accessToken: string }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    if (!r.ok) return { ok: false, error: (r.data as { error?: string }).error || "Login failed" };
    setUser(r.data.user);
    setAccessToken(r.data.accessToken);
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
    return { ok: true };
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    setUser(null);
    setAccessToken(null);
  }

  return (
    <AuthContext.Provider value={{ user, accessToken, ready, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
