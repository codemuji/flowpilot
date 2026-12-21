import SiteNav from "@/components/SiteNav";
import HealthBadge from "./components/HealthBadge";

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <SiteNav />
      <main className="flex flex-1 flex-col items-center justify-center gap-8 px-6 pb-24 text-center">
        <div className="flex flex-col items-center gap-3">
          <span className="rounded-full bg-indigo-100 px-3 py-1 text-sm font-medium text-indigo-700">
            FlowPilot
          </span>
          <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-zinc-900 sm:text-5xl">
            Website audits on autopilot
          </h1>
          <p className="max-w-xl text-lg text-zinc-600">
            Add your site, pick a plan, and get scheduled SEO &amp; performance audits with
            AI-powered suggestions.
          </p>
        </div>
        <HealthBadge />
      </main>
    </div>
  );
}
