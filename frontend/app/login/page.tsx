"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import AuthCard from "@/components/AuthCard";
import { btnPrimary, inputCls } from "@/components/ui";

export default function LoginPage() {
  const router = useRouter();
  const { login, user, ready } = useAuth();

  useEffect(() => {
    if (ready && user) router.replace("/dashboard");
  }, [ready, user, router]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const res = await login(email, password);
    setLoading(false);
    if (res.ok) router.push("/dashboard");
    else setError(res.error || "Login failed");
  }

  return (
    <AuthCard title="Log in">
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-700" htmlFor="email">Email</label>
          <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
            className={inputCls} />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-700" htmlFor="password">Password</label>
          <input id="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
            className={inputCls} />
        </div>
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <button type="submit" disabled={loading} className={`${btnPrimary} w-full`}>
          {loading ? "Logging in…" : "Log in"}
        </button>
        <div className="flex items-center justify-between pt-1 text-sm text-zinc-600">
          <Link href="/forgot-password" className="text-indigo-600 hover:underline">Forgot password?</Link>
          <Link href="/signup" className="text-indigo-600 hover:underline">Create account</Link>
        </div>
      </form>
    </AuthCard>
  );
}
