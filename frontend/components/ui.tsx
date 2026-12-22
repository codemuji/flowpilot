import { ReactNode } from "react";

/* Shared control styles — one place for button/input appearance so every
   screen stays consistent. `pressable` gives the 0.97 press feedback. */
export const btnPrimary =
  "pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50";
export const btnSecondary =
  "pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 shadow-sm hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50";
export const btnDanger =
  "pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50";
export const btnSmall =
  "pressable inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50";
export const inputCls =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200";

/** Centered spinner for full-page loading states. */
export function Spinner() {
  return (
    <main className="flex flex-1 items-center justify-center" role="status" aria-label="Loading">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-300 border-t-indigo-600" />
    </main>
  );
}

/** Pulsing skeleton block for list/card loading states. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-zinc-200 ${className}`} />;
}

/** Standard error banner with optional retry — used by every data page. */
export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-4" role="alert">
      <p className="text-sm text-red-700">{message}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-3 min-h-11 rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
        >
          Retry
        </button>
      )}
    </div>
  );
}

/** Score thresholds shared everywhere: green ≥90, amber 50–89, red <50. */
export function scoreTone(score: number | null | undefined): "good" | "mid" | "bad" | "none" {
  if (score == null) return "none";
  if (score >= 90) return "good";
  if (score >= 50) return "mid";
  return "bad";
}

const scoreChip: Record<string, { chip: string; dot: string }> = {
  good: { chip: "bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
  mid: { chip: "bg-amber-50 text-amber-700", dot: "bg-amber-500" },
  bad: { chip: "bg-red-50 text-red-700", dot: "bg-red-500" },
  none: { chip: "bg-zinc-100 text-zinc-500", dot: "bg-zinc-400" },
};

export function ScorePill({ score }: { score: number | null | undefined }) {
  const tone = scoreTone(score);
  const s = scoreChip[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${s.chip}`}
      aria-label={score == null ? "No score yet" : `Score ${score} out of 100`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      {score == null ? "—" : `${score}/100`}
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    active: "bg-emerald-50 text-emerald-700",
    paused: "bg-amber-50 text-amber-700",
    success: "bg-emerald-50 text-emerald-700",
    failed: "bg-red-50 text-red-700",
    queued: "bg-zinc-100 text-zinc-600",
    running: "bg-indigo-50 text-indigo-700",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${styles[status] || "bg-zinc-100 text-zinc-600"}`}
    >
      {status}
    </span>
  );
}

/** Consistent section card used by dashboard/detail/billing/admin. */
export function Card({
  title,
  action,
  children,
  className = "",
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-xl border border-zinc-200 bg-white p-5 shadow-sm ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3">
          {title && <h2 className="font-semibold text-zinc-900">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
