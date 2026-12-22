"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";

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
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4 rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-semibold text-zinc-900">Reset password</h1>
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
          </div>
        ) : (
          <>
            <div className="space-y-1">
              <label className="text-sm font-medium text-zinc-700" htmlFor="email">Email</label>
              <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200" />
            </div>
            <button type="submit" disabled={loading}
              className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
              {loading ? "Sending…" : "Send reset link"}
            </button>
          </>
        )}
        <p className="text-center text-sm text-zinc-600">
          <Link href="/login" className="text-indigo-600 hover:underline">Back to log in</Link>
        </p>
      </form>
    </main>
  );
}
