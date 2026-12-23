"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { Spinner, Skeleton, ErrorBanner, ScorePill, StatusPill, btnPrimary, btnSecondary, btnSmall, inputCls } from "@/components/ui";
import SiteAvatar from "@/components/SiteAvatar";

interface LatestRun {
  _id: string;
  status: "queued" | "running" | "success" | "failed";
  score: number | null;
  trigger: "schedule" | "manual";
  createdAt: string;
}

interface Website {
  _id: string;
  url: string;
  name: string;
  status: "active" | "paused";
  lastAuditAt: string | null;
  nextRunAt?: string | null;
  latestRun?: LatestRun | null;
}

export default function WebsitesPage() {
  const { ready, user, apiDown, apiAuth } = useAuth();
  const router = useRouter();
  const [sites, setSites] = useState<Website[]>([]);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [auditing, setAuditing] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [toggling, setToggling] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    const r = await apiAuth<{ websites: Website[] }>("/websites");
    if (r.ok) {
      setSites(r.data.websites);
      setLoadError("");
    } else {
      setLoadError((r.data as { error?: string }).error || "Could not load websites");
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (ready && !user && !apiDown) router.replace("/login");
  }, [ready, user, apiDown, router]);

  useEffect(() => {
    if (!ready || (!user && !apiDown)) return;
    // Defer so load()'s setState never runs synchronously in the effect.
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [ready, user, apiDown, load]);

  async function addSite(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setAdding(true);
    const r = await apiAuth<{ website: Website }>("/websites", {
      method: "POST",
      body: JSON.stringify({ url, name }),
    });
    setAdding(false);
    if (r.ok) {
      setUrl("");
      setName("");
      await load();
    } else {
      // Rollback = the list was never mutated; surface the server's
      // plain-words reason (e.g. PLAN_LIMIT, unreachable site).
      const msg = (r.data as { error?: string }).error || "Failed to add website";
      setError(msg.replace(/^PLAN_LIMIT:\s*/i, "Plan limit reached — "));
    }
  }

  async function togglePause(site: Website) {
    const id = site._id;
    const next = site.status === "active" ? "paused" : "active";
    // Optimistic flip, rolled back if the API rejects.
    setSites((prev) => prev.map((s) => (s._id === id ? { ...s, status: next } : s)));
    setToggling((m) => ({ ...m, [id]: true }));
    const r = await apiAuth<{ website: Website }>(`/websites/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: next }),
    });
    setToggling((m) => ({ ...m, [id]: false }));
    if (r.ok) {
      await load();
    } else {
      setSites((prev) => prev.map((s) => (s._id === id ? { ...s, status: site.status } : s)));
      const msg = (r.data as { error?: string }).error || "Could not update site";
      setError(msg.replace(/^PLAN_LIMIT:\s*/i, "Plan limit reached — "));
    }
  }

  async function saveName(site: Website) {
    const id = site._id;
    const r = await apiAuth<{ website: Website }>(`/websites/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: editName }),
    });
    setEditing(null);
    if (r.ok) await load();
    else setError((r.data as { error?: string }).error || "Could not rename site");
  }

  async function runAudit(site: Website) {
    const id = site._id;
    setError("");
    setAuditing((m) => ({ ...m, [id]: "queued" }));
    const r = await apiAuth<{ run: { _id: string } }>(`/websites/${id}/audit`, { method: "POST" });
    if (!r.ok) {
      setAuditing((m) => ({ ...m, [id]: "" }));
      setError((r.data as { error?: string }).error || "Could not start audit");
      return;
    }
    for (let i = 0; i < 30; i++) {
      await new Promise((res) => setTimeout(res, 2000));
      const d = await apiAuth<{ runs: { status: string; score: number | null }[] }>(`/websites/${id}`);
      const latest = d.data.runs?.[0];
      if (!latest) continue;
      if (latest.status === "success" || latest.status === "failed") {
        setAuditing((m) => ({ ...m, [id]: latest.status === "success" ? `score: ${latest.score}` : "failed" }));
        await load();
        return;
      }
      setAuditing((m) => ({ ...m, [id]: latest.status }));
    }
    setAuditing((m) => ({ ...m, [id]: "timeout — check the site page" }));
  }

  async function remove(site: Website) {
    if (!confirm(`Delete ${site.url}? This removes its audit history too.`)) return;
    const r = await apiAuth(`/websites/${site._id}`, { method: "DELETE" });
    if (r.ok) await load();
    else setError((r.data as { error?: string }).error || "Could not delete site");
  }

  // apiDown renders the shell + error banner instead of spinning forever.
  if (!ready || (!apiDown && !user)) return <Spinner />;

  return (
    <main className="animate-fade-in mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="font-display text-2xl font-medium tracking-tight text-zinc-900">Websites</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Add your live site — audits run automatically on your plan&apos;s schedule.
      </p>

      <form onSubmit={addSite} className="mt-6 flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm sm:flex-row">
        <label htmlFor="site-url" className="sr-only">Website URL</label>
        <input
          id="site-url"
          type="text"
          required
          placeholder="https://yourwebsite.com"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className={`${inputCls} flex-1`}
        />
        <label htmlFor="site-name" className="sr-only">Name (optional)</label>
        <input
          id="site-name"
          type="text"
          placeholder="Name (optional)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={`${inputCls} sm:w-44`}
        />
        <button type="submit" disabled={adding} className={btnPrimary}>
          {adding ? "Adding…" : "Add site"}
        </button>
      </form>
      {error && <p className="mt-3 text-sm text-red-600" role="alert">{error}</p>}

      {loading ? (
        <div className="mt-6 space-y-3" aria-label="Loading websites">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}
        </div>
      ) : loadError ? (
        <div className="mt-6">
          <ErrorBanner message={loadError} onRetry={load} />
        </div>
      ) : sites.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-zinc-300 p-10 text-center">
          <p className="text-sm font-medium text-zinc-700">No websites yet</p>
          <p className="mt-1 text-sm text-zinc-500">Add your first website above — we&apos;ll audit it and rescore it on your plan&apos;s schedule.</p>
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {sites.map((site) => {
            const run = site.latestRun;
            const busy = !!auditing[site._id];
            return (
              <div key={site._id} className="lift rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                  <SiteAvatar url={site.url} name={site.name} size={36} />
                  <div className="min-w-0 flex-1">
                    {editing === site._id ? (
                      <div className="flex items-center gap-2">
                        <label htmlFor={`edit-${site._id}`} className="sr-only">Site name</label>
                        <input
                          id={`edit-${site._id}`}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className={`${inputCls} w-56`}
                          autoFocus
                        />
                        <button onClick={() => saveName(site)} className="pressable min-h-11 rounded-lg px-2 text-sm font-medium text-indigo-600 hover:underline">Save</button>
                        <button onClick={() => setEditing(null)} className="pressable min-h-11 rounded-lg px-2 text-sm text-zinc-500 hover:underline">Cancel</button>
                      </div>
                    ) : (
                      <Link href={`/websites/${site._id}`} className="block truncate font-medium text-zinc-900 hover:text-indigo-600">
                        {site.name || site.url}
                      </Link>
                    )}
                    <p className="truncate text-sm text-zinc-500">{site.url}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-400">
                      <StatusPill status={site.status} />
                      <span>
                        {site.lastAuditAt ? `last audit ${new Date(site.lastAuditAt).toLocaleString()}` : "never audited"}
                        {site.nextRunAt && site.status === "active" && ` · next ${new Date(site.nextRunAt).toLocaleString()}`}
                      </span>
                    </div>
                  </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {run?.status === "success" && run.score != null && <ScorePill score={run.score} />}
                    {run?.status === "running" || run?.status === "queued" ? (
                      <span className="inline-flex items-center rounded-lg bg-zinc-100 px-3 py-1.5 text-sm text-zinc-600">auditing…</span>
                    ) : run?.status === "failed" ? (
                      <span className="inline-flex items-center rounded-lg bg-red-50 px-3 py-1.5 text-sm font-semibold text-red-700">failed</span>
                    ) : null}
                    <button
                      onClick={() => runAudit(site)}
                      disabled={busy || site.status === "paused"}
                      className={`${btnSecondary} ${btnSmall} border-zinc-300 px-3 py-1.5`}
                    >
                      {busy ? auditing[site._id] : "Audit now"}
                    </button>
                    <button
                      onClick={() => togglePause(site)}
                      disabled={toggling[site._id]}
                      className={`${btnSecondary} ${btnSmall}`}
                    >
                      {site.status === "paused" ? "Resume" : "Pause"}
                    </button>
                    <button
                      onClick={() => { setEditing(site._id); setEditName(site.name); }}
                      className="pressable min-h-11 rounded-lg px-2 text-sm text-zinc-600 hover:underline"
                    >
                      Edit
                    </button>
                    <button onClick={() => remove(site)} className="pressable min-h-11 rounded-lg px-2 text-sm text-red-600 hover:underline">
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
