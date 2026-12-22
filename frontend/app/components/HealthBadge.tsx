"use client";

import { useEffect, useState } from "react";

type Health = { ok: boolean; service: string; db: string };

/**
 * Render free tier sleeps after ~15min idle — the first request takes
 * ~50s. A single-shot fetch shows a scary "unreachable" during every
 * cold start, so we retry a few times and say "waking up" instead.
 */
const MAX_ATTEMPTS = 4;
const RETRY_MS = 12_000;

export default function HealthBadge() {
  const [health, setHealth] = useState<Health | null>(null);
  const [failedOnce, setFailedOnce] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    async function check(n: number) {
      try {
        const res = await fetch(`${apiUrl}/api/health`);
        const data = (await res.json()) as Health;
        if (!cancelled) setHealth(data);
      } catch {
        if (cancelled) return;
        setFailedOnce(true);
        if (n < MAX_ATTEMPTS - 1) {
          timer = setTimeout(() => check(n + 1), RETRY_MS);
        } else {
          setGaveUp(true);
        }
      }
    }
    check(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  if (gaveUp) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
        Backend: API unreachable
      </div>
    );
  }

  if (!health) {
    return (
      <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-2 text-sm text-zinc-500">
        {failedOnce
          ? "Backend: waking up (free tier cold start ~50s)…"
          : "Backend: checking…"}
      </div>
    );
  }

  const dbOk = health.db === "connected";
  return (
    <div className="inline-flex items-center gap-3 rounded-full border border-zinc-200 bg-white px-4 py-2 text-sm shadow-sm">
      <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
        <span className={`absolute inline-flex h-full w-full rounded-full ${health.ok ? "bg-emerald-400" : "bg-red-400"} animate-ping opacity-60`} />
        <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${health.ok ? "bg-emerald-500" : "bg-red-500"}`} />
      </span>
      <span className="font-medium text-zinc-700">API {health.ok ? "online" : "degraded"}</span>
      <span className="text-zinc-300" aria-hidden="true">|</span>
      <span className={dbOk ? "text-zinc-500" : "font-medium text-amber-600"}>
        Database {health.db}
      </span>
    </div>
  );
}
