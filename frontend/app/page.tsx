import Link from "next/link";
import HealthBadge from "./components/HealthBadge";

const PLANS = [
  {
    name: "Free",
    price: "$0",
    tagline: "Try it on one site",
    features: ["1 website", "Daily scheduled audits", "SEO, technical, accessibility & performance scores", "Issue list with severity"],
    cta: "Start free",
    href: "/signup",
    highlight: false,
  },
  {
    name: "Pro",
    price: "$9",
    tagline: "For freelancers & small teams",
    features: ["10 websites", "Hourly scheduled audits", "AI-powered fix suggestions", "Full issue history"],
    cta: "Go Pro",
    href: "/signup",
    highlight: true,
  },
  {
    name: "Business",
    price: "$29",
    tagline: "For agencies & studios",
    features: ["Unlimited websites", "Audits every 15 minutes", "AI suggestions + priority queue", "Team-scale reporting"],
    cta: "Go Business",
    href: "/signup",
    highlight: false,
  },
];

const STEPS = [
  {
    n: "1",
    title: "Add your site",
    body: "Paste a URL — we validate it, check it's reachable, and guard against unsafe targets.",
  },
  {
    n: "2",
    title: "We audit on schedule",
    body: "A job scheduler re-scans your site on your plan's cadence — daily, hourly, or every 15 minutes.",
  },
  {
    n: "3",
    title: "Get scores + AI fixes",
    body: "Overall and per-category scores, prioritized issues, and AI suggestions grounded in real findings.",
  },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      {/* Hero */}
      <main className="flex flex-1 flex-col">
        <section className="mx-auto flex w-full max-w-5xl flex-col items-center gap-6 px-6 pt-16 pb-12 text-center sm:pt-24">
          <span className="rounded-full bg-indigo-100 px-4 py-1.5 text-sm font-medium text-indigo-700">
            Website audits on autopilot
          </span>
          <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-zinc-900 sm:text-6xl">
            Know your site&apos;s health — without checking it yourself.
          </h1>
          <p className="max-w-2xl text-lg text-zinc-600 sm:text-xl">
            FlowPilot crawls your pages on a schedule, scores technical health, SEO,
            accessibility and performance, then tells you exactly what to fix — with
            AI suggestions on paid plans.
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/signup"
              className="inline-flex min-h-11 items-center rounded-lg bg-indigo-600 px-6 py-3 text-base font-medium text-white shadow-sm hover:bg-indigo-700"
            >
              Start free — no card required
            </Link>
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center rounded-lg border border-zinc-300 px-6 py-3 text-base font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Log in
            </Link>
          </div>
          <HealthBadge />
        </section>

        {/* How it works */}
        <section className="border-y border-zinc-200 bg-zinc-50">
          <div className="mx-auto w-full max-w-5xl px-6 py-14">
            <h2 className="text-center text-2xl font-semibold text-zinc-900">How it works</h2>
            <div className="mt-8 grid gap-6 sm:grid-cols-3">
              {STEPS.map((s) => (
                <div key={s.n} className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700">
                    {s.n}
                  </span>
                  <h3 className="mt-3 font-semibold text-zinc-900">{s.title}</h3>
                  <p className="mt-1 text-sm text-zinc-600">{s.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section className="mx-auto w-full max-w-5xl px-6 py-14">
          <h2 className="text-center text-2xl font-semibold text-zinc-900">Simple pricing</h2>
          <p className="mt-2 text-center text-sm text-zinc-500">
            Every plan includes the full audit engine — paid plans add frequency, sites and AI.
          </p>
          <div className="mt-8 grid gap-6 sm:grid-cols-3">
            {PLANS.map((p) => (
              <div
                key={p.name}
                className={`flex flex-col rounded-xl border p-6 shadow-sm ${
                  p.highlight ? "border-indigo-400 bg-indigo-50/50 ring-1 ring-indigo-300" : "border-zinc-200 bg-white"
                }`}
              >
                <div className="flex items-baseline justify-between">
                  <h3 className="font-semibold text-zinc-900">{p.name}</h3>
                  {p.highlight && (
                    <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-medium text-white">Popular</span>
                  )}
                </div>
                <p className="mt-1 text-sm text-zinc-500">{p.tagline}</p>
                <p className="mt-3 text-3xl font-bold text-zinc-900">
                  {p.price}
                  <span className="text-sm font-normal text-zinc-500">/mo</span>
                </p>
                <ul className="mt-4 flex-1 space-y-2 text-sm text-zinc-600">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 fill-emerald-500" aria-hidden="true">
                        <path d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 1 1 1.4-1.4l3.3 3.3 6.8-6.8a1 1 0 0 1 1.4 0Z" />
                      </svg>
                      {f}
                    </li>
                  ))}
                </ul>
                <Link
                  href={p.href}
                  className={`mt-6 inline-flex min-h-11 items-center justify-center rounded-lg px-4 py-2.5 text-sm font-medium ${
                    p.highlight
                      ? "bg-indigo-600 text-white hover:bg-indigo-700"
                      : "border border-zinc-300 text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  {p.cta}
                </Link>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200">
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center justify-between gap-3 px-6 py-6 text-sm text-zinc-500 sm:flex-row">
          <p>FlowPilot — website audits on autopilot</p>
          <div className="flex gap-5">
            <Link href="/login" className="hover:text-zinc-800">Log in</Link>
            <Link href="/signup" className="hover:text-zinc-800">Sign up</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
