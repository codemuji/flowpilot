import { ReactNode } from "react";

/** Shared shell for auth screens — brand mark, soft gradient backdrop,
 *  one entrance animation. Keeps login/signup/reset visually identical. */
export default function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="relative flex flex-1 items-center justify-center overflow-hidden px-6 py-16">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_45%_at_50%_0%,rgb(140_179_29/0.12),transparent_70%),radial-gradient(35%_30%_at_85%_15%,rgb(45_63_14/0.35),transparent_70%)]"
      />
      <div className="animate-fade-up relative w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-8 shadow-[0_24px_60px_-24px_rgb(0_0_0/0.6)]">
        <div className="mb-6 flex items-center gap-2.5">
          <span
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#8CB31D] text-sm font-bold text-white shadow-sm"
            aria-hidden="true"
          >
            F
          </span>
          <span className="text-sm font-semibold tracking-tight text-zinc-900">FlowPilot</span>
        </div>
        <h1 className="font-display text-2xl font-medium tracking-tight text-zinc-900">{title}</h1>
        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}
