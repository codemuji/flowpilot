"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";

interface Website {
  _id: string;
  id?: string;
  url: string;
  name: string;
  status: "active" | "paused";
  lastAuditAt: string | null;
}

interface AuditRun {
  _id: string;
  status: "queued" | "running" | "success" | "failed";
  score: number | null;
  error: string | null;
  trigger: string;
  createdAt: string;
}

export default function WebsitesPage() {
  const { accessToken, ready, user } = useAuth();
  const [sites, setSites] = useState<Website[]>([]);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [auditing, setAuditing] = useState<Record<string, string>>({}); // siteId -> status text
  const [scores, setScores] = useState<Record<string, number | null>>({});

  const headers = { Authorization: `Bearer ${accessToken}` };

  const load = useCallback(async () => {
    const r = await api<{ websites: Website[] }>("/websites", { headers });
    if (r.ok) setSites(r.data.websites);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  useEffect(() => {
    if (ready && user) load();
  }, [ready, user, load]);

  async function addSite(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setAdding(true);
    const r = await api<{ website: Website }>("/websites", {
      method: "POST",
      headers,
      body: JSON.stringify({ url, name }),
    });
    setAdding(false);
    if (r.ok) {
      setUrl("");
      setName("");
      await load();
    } else {
      setError((r.data as { error?: string }).error || "Failed to add website");
    }
  }

  async function runAudit(site: Website) {
    const id = site._id || site.id || "";
    setError("");
    setAuditing((m) => ({ ...m, [id]: "queued" }));
    const r = await api<{ run: AuditRun }>(`/websites/${id}/audit`, { method: "POST", headers });
    if (!r.ok) {
      setAuditing((m) => ({ ...m, [id]: "" }));
      setError((r.data as { error?: string }).error || "Could not start audit");
      return;
    }
    // Poll the website detail until the run finishes
    for (let i = 0; i < 30; i++) {
      await new Promise((res) => setTimeout(res, 2000));
      const d = await api<{ runs: AuditRun[] }>(`/websites/${id}`, { headers });
      const latest = d.data.runs?.[0];
      if (!latest) continue;
      if (latest.status === "success" || latest.status === "failed") {
        setAuditing((m) => ({ ...m, [id]: latest.status === "success" ? `score: ${latest.score}` : "failed" }));
        setScores((m) => ({ ...m, [id]: latest.score }));
        await load();
        return;
      }
      setAuditing((m) => ({ ...m, [id]: latest.status }));
    }
    setAuditing((m) => ({ ...m, [id]: "timeout" }));
  }

  async function remove(site: Website) {
    const id = site._id || site.id || "";
    if (!confirm(`Delete ${site.url}? This removes its audit history too.`)) return;
    await api(`/websites/${id}`, { method: "DELETE", headers });
    await load();
  }

  if (!ready || loading) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-300 border-t-indigo-600" />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">
      <h1 className="text-2xl font-semibold text-zinc-900">Websites</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Add your live site — audits run on your plan&apos;s schedule (manual runs available now).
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

      <div className="mt-6 space-y-3">
        {sites.length === 0 && (
          <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500">
            No websites yet — add your first one above.
          </div>
        )}
        {sites.map((site) => {
          const id = site._id || site.id || "";
          return (
            <div key={id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4">
              <div className="min-w-0">
                <p className="truncate font-medium text-zinc-900">{site.name || site.url}</p>
                <p className="truncate text-sm text-zinc-500">{site.url}</p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {site.status === "paused" && <span className="text-amber-600">paused · </span>}
                  {site.lastAuditAt ? `last audit ${new Date(site.lastAuditAt).toLocaleString()}` : "never audited"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {scores[id] != null && (
                  <span className="rounded-lg bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-700">
                    {scores[id]}/100
                  </span>
                )}
                <button
                  onClick={() => runAudit(site)}
                  disabled={!!auditing[id] && auditing[id] !== ""}
                  className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                >
                  {auditing[id] ? auditing[id] : "Audit now"}
                </button>
                <button onClick={() => remove(site)} className="text-sm text-red-600 hover:underline">
                  Delete
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </main>
  );
}
