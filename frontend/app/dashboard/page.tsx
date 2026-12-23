"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Spinner, Skeleton, ErrorBanner, ScorePill, StatusPill, Card, btnPrimary, btnSecondary } from "@/components/ui";
import SiteAvatar from "@/components/SiteAvatar";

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
  nextRunAt?: string | null;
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
    if (!s.ok && !w.ok) setError("Could not load dashboard data — the API may be waking up.");
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!ready || (!user && !apiDown)) return;
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [ready, user, apiDown, load]);

  // apiDown renders the shell + error banner instead of spinning forever.
  if (!ready || (!apiDown && !user)) return <Spinner />;

  return (
    <main className="animate-fade-in mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-medium tracking-tight text-zinc-900">Dashboard</h1>
          <p className="mt-1 text-sm text-zinc-500">Welcome back{user?.name ? `, ${user.name}` : ""}.</p>
        </div>
        <button onClick={logout} className={btnSecondary}>
          Log out
        </button>
      </div>

      {error ? (
        <div className="mt-6">
          <ErrorBanner message={error} onRetry={load} />
        </div>
      ) : loading ? (
        <div className="mt-6 space-y-4" aria-label="Loading dashboard">
          <div className="grid gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}
          </div>
          <Skeleton className="h-48" />
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <Card>
              <p className="text-sm text-zinc-500">Plan</p>
              <p className="mt-1 text-xl font-semibold capitalize text-zinc-900">{sub?.plan || "—"}</p>
              <Link href="/billing" className="mt-2 inline-block text-sm font-medium text-indigo-600 hover:underline">
                Manage billing →
              </Link>
            </Card>
            <Card>
              <p className="text-sm text-zinc-500">Websites</p>
              <p className="mt-1 text-xl font-semibold text-zinc-900">
                {sub ? `${sub.usage.websites.active} active` : "—"}
                {sub?.usage.websites.limit != null && <span className="text-base font-normal text-zinc-400"> / {sub.usage.websites.limit}</span>}
              </p>
              <Link href="/websites" className="mt-2 inline-block text-sm font-medium text-indigo-600 hover:underline">
                Manage sites →
              </Link>
            </Card>
            <Card>
              <p className="text-sm text-zinc-500">AI suggestions</p>
              <p className="mt-1 text-xl font-semibold text-zinc-900">{sub ? (sub.usage.aiSuggestions ? "Enabled" : "Pro+") : "—"}</p>
              {!sub?.usage.aiSuggestions && (
                <Link href="/billing" className="mt-2 inline-block text-sm font-medium text-indigo-600 hover:underline">
                  Upgrade →
                </Link>
              )}
            </Card>
          </div>

          <section className="mt-8">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-zinc-900">Your websites</h2>
              <Link href="/websites" className="text-sm font-medium text-indigo-600 hover:underline">View all →</Link>
            </div>
            {sites.length === 0 ? (
              <div className="mt-3 rounded-xl border border-dashed border-zinc-300 p-8 text-center">
                <p className="text-sm font-medium text-zinc-700">No websites yet</p>
                <p className="mt-1 text-sm text-zinc-500">Add your first website to start getting audits.</p>
                <Link href="/websites" className={`${btnPrimary} mt-4`}>
                  Add a website
                </Link>
              </div>
            ) : (
              <div className="mt-3 space-y-2">
                {sites.slice(0, 5).map((site) => (
                  <Link
                    key={site._id}
                    href={`/websites/${site._id}`}
                    className="pressable lift flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm hover:border-indigo-300"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <SiteAvatar url={site.url} name={site.name} size={36} />
                      <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate font-medium text-zinc-900">{site.name || site.url}</p>
                        <StatusPill status={site.status} />
                      </div>
                      <p className="truncate text-sm text-zinc-500">{site.url}</p>
                      {site.status === "active" && site.nextRunAt && (
                        <p className="mt-0.5 text-xs text-zinc-400">
                          next audit {new Date(site.nextRunAt).toLocaleString()}
                        </p>
                      )}
                      </div>
                    </div>
                    {site.latestRun?.status === "failed" ? (
                      <span className="inline-flex items-center rounded-lg bg-red-50 px-3 py-1.5 text-sm font-semibold text-red-700">failed</span>
                    ) : (
                      <ScorePill score={site.latestRun?.status === "success" ? site.latestRun.score : null} />
                    )}
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
