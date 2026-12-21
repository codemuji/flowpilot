"use client";

import { useEffect, useState } from "react";

type Health = { ok: boolean; service: string; db: string } | { error: string };

export default function HealthBadge() {
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
    fetch(`${apiUrl}/api/health`)
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => setHealth({ error: "API unreachable" }));
  }, []);

  if (!health) {
    return <div className="h-10 w-64 animate-pulse rounded-lg bg-zinc-200" />;
  }

  if ("error" in health) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
        Backend: {health.error}
      </div>
    );
  }

  const dbOk = health.db === "connected";
  return (
    <div className="flex items-center gap-3 rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm shadow-sm">
      <span className={`h-2.5 w-2.5 rounded-full ${health.ok ? "bg-green-500" : "bg-red-500"}`} />
      <span className="text-zinc-700">API {health.ok ? "online" : "degraded"}</span>
      <span className="text-zinc-300">|</span>
      <span className={dbOk ? "text-zinc-700" : "text-amber-600"}>
        Database {health.db}
      </span>
    </div>
  );
}
