"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { Spinner, ErrorBanner, btnPrimary } from "@/components/ui";
import SiteAvatar from "@/components/SiteAvatar";

interface CategoryScores {
  technical: number;
  seo: number;
  accessibility: number;
  performance: number;
}

interface AuditIssue {
  category: string;
  severity: "critical" | "warning" | "info";
  message: string;
}

interface Suggestion {
  category: string;
  title: string;
  detail: string;
  priority: "high" | "medium" | "low";
  issueIndex: number;
}

interface SuggestionsDoc {
  status: "pending" | "ready" | "fallback" | "failed";
  source: "ai" | "rule-based" | null;
  model: string | null;
  items: Suggestion[];
  reason?: string;
}

interface AuditReport {
  overallScore: number;
  categoryScores: CategoryScores;
  issues: AuditIssue[];
  pagesCrawled: number;
  robotsTxt: string;
  sitemap: string;
}

interface AuditRun {
  _id: string;
  status: "queued" | "running" | "success" | "failed";
  trigger: "schedule" | "manual";
  score: number | null;
  error: string | null;
  createdAt: string;
  report: AuditReport | null;
  suggestions: SuggestionsDoc | null;
}

interface Website {
  _id: string;
  url: string;
  name: string;
  status: "active" | "paused";
  lastAuditAt: string | null;
  nextRunAt: string | null;
}

const CATEGORIES: { key: keyof CategoryScores; label: string }[] = [
  { key: "technical", label: "Technical" },
  { key: "seo", label: "SEO" },
  { key: "accessibility", label: "Accessibility" },
  { key: "performance", label: "Performance" },
];

function scoreColor(score: number) {
  if (score >= 90) return "text-emerald-600";
  if (score >= 50) return "text-amber-600";
  return "text-red-600";
}

function barColor(score: number) {
  if (score >= 90) return "bg-emerald-500";
  if (score >= 50) return "bg-amber-500";
  return "bg-red-500";
}

const severityStyle: Record<string, string> = {
  critical: "bg-red-50 text-red-700 border-red-200",
  warning: "bg-amber-50 text-amber-700 border-amber-200",
  info: "bg-zinc-50 text-zinc-600 border-zinc-200",
};

const ringColor: Record<string, string> = {
  good: "#34d399",
  mid: "#fbbf24",
  bad: "#f87171",
  none: "#2a3524",
};

/** Circular score gauge — conic-gradient ring, number overlaid in HTML
 *  so it never rotates with the SVG. */
function ScoreRing({ score }: { score: number | null }) {
  const tone = score == null ? "none" : score >= 90 ? "good" : score >= 50 ? "mid" : "bad";
  const pct = score == null ? 0 : Math.max(0, Math.min(100, score));
  return (
    <div className="relative h-28 w-28 shrink-0" role="img" aria-label={score == null ? "No score" : `Score ${score} out of 100`}>
      <div
        className="h-full w-full rounded-full"
        style={{
          background: `conic-gradient(${ringColor[tone]} ${pct}%, #2a3524 0)`,
        }}
      />
      <div className="absolute inset-[10px] flex flex-col items-center justify-center rounded-full bg-white">
        <span className={`text-2xl font-bold leading-none ${scoreColor(score ?? 0)}`}>{score ?? "—"}</span>
        <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-400">score</span>
      </div>
    </div>
  );
}

function LoadingSpinner() {
  return <Spinner />;
}

export default function WebsiteDetailPage() {
  // useParams is a client hook — Next 16 requires it under Suspense
  // so the route can prerender its shell.
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <WebsiteDetailInner />
    </Suspense>
  );
}

function WebsiteDetailInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { ready, user, apiDown, apiAuth } = useAuth();
  const [website, setWebsite] = useState<Website | null>(null);
  const [runs, setRuns] = useState<AuditRun[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [auditing, setAuditing] = useState(false);
  const [aiAllowed, setAiAllowed] = useState<boolean | null>(null);

  const load = useCallback(async () => {
    const r = await apiAuth<{ website: Website; runs: AuditRun[] }>(`/websites/${id}`);
    if (r.ok) {
      setWebsite(r.data.website);
      setRuns(r.data.runs || []);
      setError("");
    } else {
      setError((r.data as { error?: string }).error || "Could not load website");
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.id]);

  useEffect(() => {
    if (ready && !user && !apiDown) router.replace("/login");
  }, [ready, user, apiDown, router]);

  useEffect(() => {
    if (!ready || (!user && !apiDown)) return;
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [ready, user, apiDown, load]);

  // Plan gate for the AI section display — the server remains the real gate.
  useEffect(() => {
    if (!user) return;
    apiAuth<{ usage: { aiSuggestions: boolean } }>("/billing/subscription").then((r) => {
      if (r.ok) setAiAllowed(r.data.usage.aiSuggestions);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const latest = runs[0] || null;
  const report = latest?.status === "success" ? latest.report : null;
  const suggestions = latest?.suggestions || null;
  const inFlight = latest && (latest.status === "queued" || latest.status === "running" || suggestions?.status === "pending");

  // Poll while an audit or suggestion generation is in flight.
  useEffect(() => {
    if (!inFlight) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [inFlight, load]);

  async function auditNow() {
    setAuditing(true);
    const r = await apiAuth(`/websites/${id}/audit`, { method: "POST" });
    setAuditing(false);
    if (r.ok) {
      await load();
    } else {
      setError((r.data as { error?: string }).error || "Could not start audit");
    }
  }

  // apiDown renders the shell + error banner instead of spinning forever.
  if (!ready || (!apiDown && !user) || loading) {
    return <Spinner />;
  }

  if (error && !website) {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <ErrorBanner message={error} />
        <Link href="/websites" className="mt-4 inline-block text-sm text-indigo-600 hover:underline">
          ← Back to websites
        </Link>
      </main>
    );
  }

  if (!website) return null;

  return (
    <main className="animate-fade-in mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
      <Link href="/websites" className="text-sm text-zinc-500 hover:text-zinc-700">← Websites</Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <SiteAvatar url={website.url} name={website.name} size={44} />
          <div className="min-w-0">
            <h1 className="font-display truncate text-2xl font-medium tracking-tight text-zinc-900">{website.name || website.url}</h1>
            <p className="truncate text-sm text-zinc-500">{website.url}</p>
            <p className="mt-1 text-xs text-zinc-400">
              {website.status === "paused" && <span className="font-medium text-amber-600">paused · </span>}
              {website.lastAuditAt ? `last audit ${new Date(website.lastAuditAt).toLocaleString()}` : "never audited"}
              {website.nextRunAt && website.status === "active" && ` · next scheduled ${new Date(website.nextRunAt).toLocaleString()}`}
            </p>
          </div>
        </div>
        <button
          onClick={auditNow}
          disabled={auditing || website.status === "paused" || inFlight === true}
          className={btnPrimary}
        >
          {auditing || inFlight ? "Auditing…" : "Audit now"}
        </button>
      </div>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      {/* Latest score */}
      {latest ? (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center gap-6">
            <div className="flex flex-col items-center gap-2">
              {latest.status === "success" ? (
                <ScoreRing score={latest.score} />
              ) : (
                <div className="flex h-28 w-28 items-center justify-center">
                  <p className={`text-lg font-semibold ${latest.status === "failed" ? "text-red-600" : "text-zinc-500"}`}>
                    {latest.status === "failed" ? "Failed" : `${latest.status}…`}
                  </p>
                </div>
              )}
              <p className="text-xs text-zinc-400">
                {new Date(latest.createdAt).toLocaleString()} ·{" "}
                <span className={latest.trigger === "schedule" ? "text-indigo-600" : "text-zinc-500"}>
                  {latest.trigger === "schedule" ? "scheduled" : "manual"}
                </span>
              </p>
            </div>
            {report && (
              <div className="min-w-0 flex-1 space-y-2.5">
                {CATEGORIES.map(({ key, label }) => (
                  <div key={key} className="flex items-center gap-3">
                    <span className="w-24 shrink-0 text-xs text-zinc-500">{label}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-100">
                      <div
                        className={`h-full rounded-full transition-[width] duration-700 ease-snappy ${barColor(report.categoryScores[key])}`}
                        style={{ width: `${report.categoryScores[key]}%` }}
                      />
                    </div>
                    <span className="w-8 text-right text-xs font-medium tabular-nums text-zinc-600">{report.categoryScores[key]}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          {latest.status === "failed" && latest.error && (
            <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{latest.error}</p>
          )}
        </section>
      ) : (
        <div className="mt-6 rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500">
          No audits yet — click &quot;Audit now&quot; or wait for the next scheduled run.
        </div>
      )}

      {/* Issues — grouped by severity, worst first */}
      {report && report.issues.length > 0 && (
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-zinc-900">Issues ({report.issues.length})</h2>
          {(["critical", "warning", "info"] as const).map((sev) => {
            const items = report.issues.filter((i) => i.severity === sev);
            if (items.length === 0) return null;
            return (
              <div key={sev} className="mt-4 first:mt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  {sev} · {items.length}
                </p>
                <ul className="mt-1.5 space-y-2">
                  {items.map((issue, i) => (
                    <li key={i} className={`rounded-lg border px-3 py-2 text-sm ${severityStyle[issue.severity] || severityStyle.info}`}>
                      <span className="text-zinc-500">[{issue.category}]</span> {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      )}

      {/* AI suggestions */}
      <section className="mt-6 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-zinc-900">AI suggestions</h2>
          {suggestions?.source && (
            <span
              className="text-xs text-zinc-400"
              title={suggestions.reason || undefined}
            >
              {suggestions.source === "ai"
                ? `gemini · ${suggestions.model || ""}`
                : `rule-based fallback${suggestions.reason ? ` · ${suggestions.reason}` : ""}`}
            </span>
          )}
        </div>

        {aiAllowed === false ? (
          <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50 p-4 text-sm">
            <p className="text-indigo-900">AI suggestions are available on Pro and Business plans.</p>
            <Link href="/billing" className="mt-1 inline-block font-medium text-indigo-600 hover:underline">
              Upgrade to unlock →
            </Link>
          </div>
        ) : !suggestions || suggestions.status === "pending" ? (
          <p className="mt-3 text-sm text-zinc-500">Generating suggestions…</p>
        ) : suggestions.status === "failed" ? (
          <p className="mt-3 text-sm text-zinc-500">
            {suggestions.reason === "plan_required"
              ? "AI suggestions require a Pro or Business plan."
              : "Suggestions unavailable for this run."}
          </p>
        ) : suggestions.items.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">No suggestions — the audit found no issues to act on.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {suggestions.items.map((s, i) => (
              <li key={i} className="rounded-lg border border-zinc-200 p-3 text-sm">
                <div className="flex items-center gap-2">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                    s.priority === "high" ? "bg-red-50 text-red-700" : s.priority === "medium" ? "bg-amber-50 text-amber-700" : "bg-zinc-100 text-zinc-600"
                  }`}>{s.priority}</span>
                  <span className="text-xs text-zinc-400">{s.category}</span>
                </div>
                <p className="mt-1 font-medium text-zinc-900">{s.title}</p>
                <p className="mt-0.5 text-zinc-600">{s.detail}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Run history */}
      <section className="mt-6 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-zinc-900">Run history</h2>
        {runs.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">No runs yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-zinc-100">
            {runs.map((run) => (
              <li key={run._id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div>
                  <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                    run.trigger === "schedule" ? "bg-indigo-50 text-indigo-700" : "bg-zinc-100 text-zinc-600"
                  }`}>{run.trigger}</span>
                  <span className="text-zinc-500">{new Date(run.createdAt).toLocaleString()}</span>
                </div>
                <div className="text-right">
                  {run.status === "success" && <span className="font-semibold text-emerald-600">{run.score}/100</span>}
                  {run.status === "failed" && <span className="text-red-600">failed{run.error ? ` — ${run.error.slice(0, 80)}` : ""}</span>}
                  {(run.status === "queued" || run.status === "running") && <span className="text-zinc-500">{run.status}…</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
