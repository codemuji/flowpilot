"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import AuthCard from "@/components/AuthCard";
import { btnPrimary, inputCls } from "@/components/ui";

function ResetForm() {
  const params = useSearchParams();
  const token = params.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    setLoading(true);
    const r = await api("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, password }),
    });
    setLoading(false);
    if (r.ok) setDone(true);
    else setError((r.data as { error?: string }).error || "Reset failed — link may be expired");
  }

  if (!token) {
    return <p className="text-sm text-red-600" role="alert">Missing reset token. Request a new link.</p>;
  }

  if (done) {
    return (
      <div className="space-y-3 text-sm text-zinc-700">
        <p>Password updated. You can log in now.</p>
        <Link href="/login" className="text-indigo-600 underline">Go to log in</Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <label className="text-sm font-medium text-zinc-700" htmlFor="password">New password</label>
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
        {loading ? "Resetting…" : "Reset password"}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthCard title="Choose a new password">
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <ResetForm />
      </Suspense>
    </AuthCard>
  );
}
