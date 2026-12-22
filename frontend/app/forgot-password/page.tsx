"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import AuthCard from "@/components/AuthCard";
import { btnPrimary, inputCls } from "@/components/ui";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [demoLink, setDemoLink] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const r = await api<{ demoResetLink?: string | null }>("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
    setLoading(false);
    if (r.ok) {
      setSent(true);
      setDemoLink(r.data.demoResetLink || null);
    }
  }

  return (
    <AuthCard title="Reset password">
      {sent ? (
        <div className="space-y-3 text-sm text-zinc-700">
          <p>If an account exists for that email, a reset link is on its way.</p>
          {demoLink && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
              <p className="mb-1 font-medium text-amber-800">Demo mode — no real email sent:</p>
              <Link href={demoLink} className="break-all text-indigo-600 underline">
                {demoLink}
              </Link>
            </div>
          )}
          <p className="pt-2 text-center">
            <Link href="/login" className="text-indigo-600 hover:underline">Back to log in</Link>
          </p>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-zinc-700" htmlFor="email">Email</label>
            <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
              className={inputCls} />
          </div>
          <button type="submit" disabled={loading} className={`${btnPrimary} w-full`}>
            {loading ? "Sending…" : "Send reset link"}
          </button>
          <p className="pt-1 text-center text-sm text-zinc-600">
            <Link href="/login" className="text-indigo-600 hover:underline">Back to log in</Link>
          </p>
        </form>
      )}
    </AuthCard>
  );
}
