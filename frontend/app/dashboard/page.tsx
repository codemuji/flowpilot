"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";

interface SubscriptionView {
  plan: string;
  status: string;
  usage: {
    websites: { used: number; limit: number | null; active: number };
    aiSuggestions: boolean;
    auditIntervalMinutes: number;
  };
}

interface WebsiteItem {
  _id: string;
  url: string;
  name: string;
  status: string;
  latestRun?: { status: string; score: number | null } | null;
}

export default function DashboardPage() {
  const { user, ready, apiDown, logout, apiAuth } = useAuth();
  const router = useRouter();
  const [sub, setSub] = useState<SubscriptionView | null>(null);
  const [sites, setSites] = useState<WebsiteItem[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (ready && !user && !apiDown) router.replace("/login");
  }, [ready, user, apiDown, router]);

  const load = useCallback(async () => {
    const [s, w] = await Promise.all([
      apiAuth<SubscriptionView>("/billing/subscription"),
      apiAuth<{ websites: WebsiteItem[] }>("/websites"),
    ]);
    if (s.ok) setSub(s.data);
    if (w.ok) setSites(w.data.websites);
    if (!s.ok && !w.ok) setError("Could not load dashboard data");
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!ready || (!user && !apiDown)) return;
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [ready, user, load]);

  if (!ready || !user || loading) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-300 border-t-indigo-600" />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Dashboard</h1>
          <p className="mt-1 text-sm text-zinc-500">Welcome back, {user.name}.</p>
        </div>
        <button onClick={logout} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
          Log out
        </button>
      </div>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-200 bg-white p-5">
          <p className="text-sm text-zinc-500">Plan</p>
          <p className="mt-1 text-xl font-semibold capitalize text-zinc-900">{sub?.plan || "—"}</p>
          <Link href="/billing" className="mt-2 inline-block text-sm text-indigo-600 hover:underline">
            Manage billing →
          </Link>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-5">
          <p className="text-sm text-zinc-500">Websites</p>
          <p className="mt-1 text-xl font-semibold text-zinc-900">
            {sub ? `${sub.usage.websites.active} active` : "—"}
            {sub?.usage.websites.limit != null && <span className="text-base font-normal text-zinc-400"> / {sub.usage.websites.limit}</span>}
          </p>
          <Link href="/websites" className="mt-2 inline-block text-sm text-indigo-600 hover:underline">
            Manage sites →
          </Link>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-5">
          <p className="text-sm text-zinc-500">AI suggestions</p>
          <p className="mt-1 text-xl font-semibold text-zinc-900">{sub ? (sub.usage.aiSuggestions ? "Enabled" : "Pro+") : "—"}</p>
          {!sub?.usage.aiSuggestions && (
            <Link href="/billing" className="mt-2 inline-block text-sm text-indigo-600 hover:underline">
              Upgrade →
            </Link>
          )}
        </div>
      </div>

      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-zinc-900">Your websites</h2>
          <Link href="/websites" className="text-sm text-indigo-600 hover:underline">View all →</Link>
        </div>
        {sites.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-zinc-300 p-8 text-center">
            <p className="text-sm font-medium text-zinc-700">No websites yet</p>
            <p className="mt-1 text-sm text-zinc-500">Add your first website to start getting audits.</p>
            <Link href="/websites" className="mt-3 inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
              Add a website
            </Link>
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            {sites.slice(0, 5).map((site) => (
              <Link
                key={site._id}
                href={`/websites/${site._id}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 hover:border-indigo-300"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-zinc-900">{site.name || site.url}</p>
                  <p className="truncate text-sm text-zinc-500">{site.url}</p>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  {site.status === "paused" && <span className="text-xs text-amber-600">paused</span>}
                  {site.latestRun?.status === "success" && site.latestRun.score != null ? (
                    <span className={`rounded-lg px-2.5 py-1 font-semibold ${
                      site.latestRun.score >= 80 ? "bg-emerald-50 text-emerald-700" : site.latestRun.score >= 50 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"
                    }`}>{site.latestRun.score}/100</span>
                  ) : site.latestRun?.status === "failed" ? (
                    <span className="text-xs text-red-600">failed</span>
                  ) : (
                    <span className="text-xs text-zinc-400">no audit yet</span>
                  )}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
