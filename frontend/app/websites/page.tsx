"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";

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

function scoreColor(score: number | null) {
  if (score == null) return "bg-zinc-100 text-zinc-500";
  if (score >= 80) return "bg-emerald-50 text-emerald-700";
  if (score >= 50) return "bg-amber-50 text-amber-700";
  return "bg-red-50 text-red-700";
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
  }, [ready, user, load]);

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

  if (!ready || !user || loading) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-300 border-t-indigo-600" />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-2xl font-semibold text-zinc-900">Websites</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Add your live site — audits run automatically on your plan&apos;s schedule.
      </p>

      <form onSubmit={addSite} className="mt-6 flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-4 sm:flex-row">
        <input
          type="text"
          required
          placeholder="https://yourwebsite.com"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
        />
        <input
          type="text"
          placeholder="Name (optional)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none sm:w-44"
        />
        <button
          type="submit"
          disabled={adding}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {adding ? "Adding…" : "Add site"}
        </button>
      </form>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      {loadError ? (
        <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-6 text-center">
          <p className="text-sm text-red-700">{loadError}</p>
          <button onClick={load} className="mt-3 rounded-lg border border-red-300 px-4 py-1.5 text-sm text-red-700 hover:bg-red-100">
            Retry
          </button>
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
              <div key={site._id} className="rounded-xl border border-zinc-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {editing === site._id ? (
                      <div className="flex items-center gap-2">
                        <input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="rounded-lg border border-zinc-300 px-2 py-1 text-sm"
                          autoFocus
                        />
                        <button onClick={() => saveName(site)} className="text-sm font-medium text-indigo-600 hover:underline">Save</button>
                        <button onClick={() => setEditing(null)} className="text-sm text-zinc-500 hover:underline">Cancel</button>
                      </div>
                    ) : (
                      <Link href={`/websites/${site._id}`} className="block truncate font-medium text-zinc-900 hover:text-indigo-600">
                        {site.name || site.url}
                      </Link>
                    )}
                    <p className="truncate text-sm text-zinc-500">{site.url}</p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {site.status === "paused" && <span className="font-medium text-amber-600">paused · </span>}
                      {site.lastAuditAt ? `last audit ${new Date(site.lastAuditAt).toLocaleString()}` : "never audited"}
                      {site.nextRunAt && site.status === "active" && ` · next ${new Date(site.nextRunAt).toLocaleString()}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {run?.status === "success" && run.score != null && (
                      <span className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${scoreColor(run.score)}`}>
                        {run.score}/100
                      </span>
                    )}
                    {run?.status === "running" || run?.status === "queued" ? (
                      <span className="rounded-lg bg-zinc-100 px-3 py-1.5 text-sm text-zinc-600">auditing…</span>
                    ) : run?.status === "failed" ? (
                      <span className="rounded-lg bg-red-50 px-3 py-1.5 text-sm text-red-600">failed</span>
                    ) : null}
                    <button
                      onClick={() => runAudit(site)}
                      disabled={busy || site.status === "paused"}
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                    >
                      {busy ? auditing[site._id] : "Audit now"}
                    </button>
                    <button
                      onClick={() => togglePause(site)}
                      disabled={toggling[site._id]}
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                    >
                      {site.status === "paused" ? "Resume" : "Pause"}
                    </button>
                    <button
                      onClick={() => { setEditing(site._id); setEditName(site.name); }}
                      className="text-sm text-zinc-600 hover:underline"
                    >
                      Edit
                    </button>
                    <button onClick={() => remove(site)} className="text-sm text-red-600 hover:underline">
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
