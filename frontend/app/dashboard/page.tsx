"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/components/AuthProvider";

export default function DashboardPage() {
  const { user, ready, logout } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  if (!ready || !user) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-300 border-t-indigo-600" />
      </main>
    );
  }

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-semibold text-zinc-900">Dashboard</h1>
        <p className="mt-1 text-sm text-zinc-500">Account overview — full dashboard lands in Step 7.</p>
        <dl className="mt-6 space-y-3 text-sm">
          <div className="flex justify-between border-b border-zinc-100 pb-2">
            <dt className="text-zinc-500">Name</dt>
            <dd className="font-medium text-zinc-900">{user.name}</dd>
          </div>
          <div className="flex justify-between border-b border-zinc-100 pb-2">
            <dt className="text-zinc-500">Email</dt>
            <dd className="font-medium text-zinc-900">{user.email}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-zinc-500">Role</dt>
            <dd className="font-medium text-zinc-900">{user.role}</dd>
          </div>
        </dl>
        <div className="mt-8 flex gap-3">
          <Link href="/billing" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
            Billing &amp; plan
          </Link>
          <button
            onClick={logout}
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Log out
          </button>
          <Link href="/" className="rounded-lg px-4 py-2 text-sm text-indigo-600 hover:underline">
            Back home
          </Link>
        </div>
      </div>
    </main>
  );
}
