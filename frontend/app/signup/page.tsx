"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import AuthCard from "@/components/AuthCard";
import { btnPrimary, inputCls } from "@/components/ui";

export default function SignupPage() {
  const router = useRouter();
  const { signup, user, ready } = useAuth();

  useEffect(() => {
    if (ready && user) router.replace("/dashboard");
  }, [ready, user, router]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    setLoading(true);
    const res = await signup(name, email, password);
    setLoading(false);
    if (res.ok) router.push("/dashboard");
    else setError(res.error || "Signup failed");
  }

  return (
    <AuthCard title="Create account">
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-700" htmlFor="name">Name</label>
          <input id="name" type="text" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)}
            className={inputCls} />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-700" htmlFor="email">Email</label>
          <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
            className={inputCls} />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-700" htmlFor="password">Password</label>
          <input id="password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)}
            className={inputCls} />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-zinc-700" htmlFor="confirm">Confirm password</label>
          <input id="confirm" type="password" required minLength={8} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
            className={inputCls} />
        </div>
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <button type="submit" disabled={loading} className={`${btnPrimary} w-full`}>
          {loading ? "Creating account…" : "Sign up"}
        </button>
        <p className="pt-1 text-center text-sm text-zinc-600">
          Already have an account? <Link href="/login" className="text-indigo-600 hover:underline">Log in</Link>
        </p>
      </form>
    </AuthCard>
  );
}
