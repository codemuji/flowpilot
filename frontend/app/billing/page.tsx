"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";

interface PlanInfo {
  id: string;
  name: string;
  priceUsd: number;
  websites: number;
  auditIntervalMinutes: number;
  aiSuggestions: boolean;
  queuePriority: boolean;
}

interface SubscriptionView {
  plan: string;
  status: string;
  currentPeriodEnd: string | null;
  usage: {
    websites: { used: number; limit: number | null; active: number };
    aiSuggestions: boolean;
    auditIntervalMinutes: number;
    queuePriority: boolean;
  };
}

function intervalLabel(minutes: number) {
  if (minutes % 1440 === 0) return `every ${minutes / 1440} day${minutes === 1440 ? "" : "s"}`;
  if (minutes % 60 === 0) return `every ${minutes / 60} hour${minutes === 60 ? "" : "s"}`;
  return `every ${minutes} min`;
}

export default function BillingPage() {
  const { accessToken, ready, user, apiDown, apiAuth } = useAuth();
  const router = useRouter();
  const [sub, setSub] = useState<SubscriptionView | null>(null);
  const [plans, setPlans] = useState<PlanInfo[]>([]);
  const [checkout, setCheckout] = useState<{ sessionId: string; plan: string } | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    const [s, p] = await Promise.all([
      apiAuth<SubscriptionView>("/billing/subscription"),
      apiAuth<{ plans: PlanInfo[] }>("/billing/plans"),
    ]);
    if (s.ok) setSub(s.data);
    if (p.ok) setPlans(p.data.plans);
    setLoadError(s.ok || p.ok ? "" : "Could not load billing info — check your connection and retry.");
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  useEffect(() => {
    if (ready && !user && !apiDown) router.replace("/login");
  }, [ready, user, apiDown, router]);

  useEffect(() => {
    if (!ready || (!user && !apiDown)) return;
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [ready, user, load]);

  async function startCheckout(plan: string) {
    setError("");
    const r = await apiAuth<{ sessionId: string }>("/billing/checkout", {
      method: "POST",
      body: JSON.stringify({ plan }),
    });
    if (r.ok) setCheckout({ sessionId: r.data.sessionId, plan });
    else setError((r.data as { error?: string }).error || "Checkout failed");
  }

  async function pay() {
    if (!checkout) return;
    setPaying(true);
    setError("");
    const r = await apiAuth(`/billing/checkout/${checkout.sessionId}/pay`, {
      method: "POST",
    });
    setPaying(false);
    if (r.ok) {
      setCheckout(null);
      await load();
    } else {
      setError((r.data as { error?: string }).error || "Payment failed");
    }
  }

  async function cancel() {
    if (!confirm("Cancel your subscription? You will drop to the Free plan.")) return;
    const r = await apiAuth("/billing/cancel", { method: "POST" });
    if (r.ok) await load();
    else setError((r.data as { error?: string }).error || "Cancel failed");
  }

  if (!ready || !user || loading) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-300 border-t-indigo-600" />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-10">
      <h1 className="text-2xl font-semibold text-zinc-900">Billing &amp; plan</h1>

      {sub && (
        <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-zinc-500">Current plan</p>
              <p className="text-xl font-semibold text-zinc-900">
                {sub.plan.charAt(0).toUpperCase() + sub.plan.slice(1)}
                {sub.status !== "active" && (
                  <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                    {sub.status}
                  </span>
                )}
              </p>
            </div>
            {sub.plan !== "free" && (
              <button onClick={cancel} className="text-sm text-red-600 hover:underline">
                Cancel subscription
              </button>
            )}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div className="rounded-lg bg-zinc-50 p-3">
              <p className="text-zinc-500">Websites</p>
              <p className="font-semibold text-zinc-900">
                {sub.usage.websites.used}
                {sub.usage.websites.limit !== null && ` / ${sub.usage.websites.limit}`}
              </p>
            </div>
            <div className="rounded-lg bg-zinc-50 p-3">
              <p className="text-zinc-500">Audit frequency</p>
              <p className="font-semibold text-zinc-900">{intervalLabel(sub.usage.auditIntervalMinutes)}</p>
            </div>
            <div className="rounded-lg bg-zinc-50 p-3">
              <p className="text-zinc-500">AI suggestions</p>
              <p className="font-semibold text-zinc-900">{sub.usage.aiSuggestions ? "Yes" : "No"}</p>
            </div>
            <div className="rounded-lg bg-zinc-50 p-3">
              <p className="text-zinc-500">Queue priority</p>
              <p className="font-semibold text-zinc-900">{sub.usage.queuePriority ? "Yes" : "No"}</p>
            </div>
          </div>
        </div>
      )}

      {checkout && (
        <div className="mt-4 rounded-xl border-2 border-indigo-300 bg-indigo-50 p-5">
          <p className="font-medium text-indigo-900">Mock checkout — {checkout.plan} plan</p>
          <p className="mt-1 text-sm text-indigo-700">
            This is a fake payment screen (no real gateway). Click Pay to simulate a successful payment —
            it fires a signed webhook through the real pipeline.
          </p>
          <button
            onClick={pay}
            disabled={paying}
            className="mt-3 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {paying ? "Processing…" : `Pay $${plans.find((p) => p.id === checkout.plan)?.priceUsd ?? "?"}`}
          </button>
        </div>
      )}

      {loadError && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-center">
          <p className="text-sm text-red-700">{loadError}</p>
          <button onClick={load} className="mt-2 rounded-lg border border-red-300 px-4 py-1.5 text-sm text-red-700 hover:bg-red-100">
            Retry
          </button>
        </div>
      )}

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {plans.length === 0 && !loadError && (
          <p className="col-span-3 text-sm text-zinc-500">No plans available right now.</p>
        )}
        {plans.map((plan) => {
          const current = sub?.plan === plan.id;
          return (
            <div
              key={plan.id}
              className={`rounded-xl border p-5 ${current ? "border-indigo-400 bg-indigo-50/50" : "border-zinc-200 bg-white"}`}
            >
              <h2 className="font-semibold text-zinc-900">{plan.name}</h2>
              <p className="mt-1 text-2xl font-bold text-zinc-900">
                ${plan.priceUsd}
                <span className="text-sm font-normal text-zinc-500">/mo</span>
              </p>
              <ul className="mt-3 space-y-1.5 text-sm text-zinc-600">
                <li>{plan.websites === Infinity ? "Unlimited" : plan.websites} websites</li>
                <li>Audits {intervalLabel(plan.auditIntervalMinutes)}</li>
                <li>{plan.aiSuggestions ? "AI suggestions" : "No AI suggestions"}</li>
                {plan.queuePriority && <li>Priority job queue</li>}
              </ul>
              <button
                onClick={() => startCheckout(plan.id)}
                disabled={current || plan.id === "free"}
                className={`mt-4 w-full rounded-lg px-4 py-2 text-sm font-medium ${
                  current
                    ? "cursor-default bg-zinc-100 text-zinc-500"
                    : "bg-indigo-600 text-white hover:bg-indigo-700"
                } disabled:opacity-60`}
              >
                {current ? "Current plan" : plan.id === "free" ? "Free tier" : `Switch to ${plan.name}`}
              </button>
            </div>
          );
        })}
      </div>
    </main>
  );
}
