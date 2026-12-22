"use client";

import Link from "next/link";
import { useAuth } from "./AuthProvider";

export default function SiteNav() {
  const { user, ready, logout } = useAuth();

  return (
    <header className="flex items-center justify-between px-6 py-4">
      <Link href="/" className="text-lg font-semibold text-zinc-900">
        FlowPilot
      </Link>
      <nav className="flex items-center gap-4 text-sm">
        {ready && user ? (
          <>
            <span className="hidden text-zinc-500 sm:inline">{user.email}</span>
            <Link href="/websites" className="text-zinc-600 hover:text-zinc-900">
              Websites
            </Link>
            <Link href="/billing" className="text-zinc-600 hover:text-zinc-900">
              Billing
            </Link>
            {user.role === "admin" && (
              <Link href="/admin" className="text-zinc-600 hover:text-zinc-900">
                Admin
              </Link>
            )}
            <Link
              href="/dashboard"
              className="rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-700"
            >
              Dashboard
            </Link>
            <button onClick={logout} className="text-zinc-600 hover:text-zinc-900">
              Log out
            </button>
          </>
        ) : (
          <>
            <Link href="/login" className="text-zinc-600 hover:text-zinc-900">
              Log in
            </Link>
            <Link
              href="/signup"
              className="rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-700"
            >
              Sign up
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}
