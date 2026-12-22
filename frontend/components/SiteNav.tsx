"use client";

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "./AuthProvider";

export default function SiteNav() {
  const { user, ready, logout } = useAuth();
  const [open, setOpen] = useState(false);

  const linkCls = "block rounded-lg px-3 py-2 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900";
  const ctaCls =
    "inline-flex min-h-11 items-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700";

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-200/80 bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight text-zinc-900">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-bold text-white shadow-sm" aria-hidden="true">F</span>
          FlowPilot
        </Link>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-1 text-sm sm:flex" aria-label="Main">
          {ready && user ? (
            <>
              <span className="mr-2 hidden max-w-40 truncate text-zinc-500 lg:inline">{user.email}</span>
              <Link href="/websites" className={linkCls}>Websites</Link>
              <Link href="/billing" className={linkCls}>Billing</Link>
              {user.role === "admin" && <Link href="/admin" className={linkCls}>Admin</Link>}
              <Link href="/dashboard" className={ctaCls}>Dashboard</Link>
              <button onClick={logout} className={`${linkCls} min-h-11`}>
                Log out
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className={linkCls}>Log in</Link>
              <Link href="/signup" className={ctaCls}>Sign up</Link>
            </>
          )}
        </nav>

        {/* Mobile hamburger */}
        <button
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 sm:hidden"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
        >
          <svg viewBox="0 0 20 20" className="h-5 w-5 fill-current" aria-hidden="true">
            {open ? (
              <path d="M4.3 4.3a1 1 0 0 1 1.4 0L10 8.6l4.3-4.3a1 1 0 1 1 1.4 1.4L11.4 10l4.3 4.3a1 1 0 0 1-1.4 1.4L10 11.4l-4.3 4.3a1 1 0 0 1-1.4-1.4L8.6 10 4.3 5.7a1 1 0 0 1 0-1.4Z" />
            ) : (
              <path d="M3 5h14a1 1 0 0 0 0-2H3a1 1 0 0 0 0 2Zm0 5h14a1 1 0 0 0 0-2H3a1 1 0 0 0 0 2Zm0 5h14a1 1 0 0 0 0-2H3a1 1 0 0 0 0 2Z" />
            )}
          </svg>
        </button>
      </div>

      {/* Mobile menu */}
      {open && (
        <nav className="border-t border-zinc-200 px-4 py-2 sm:hidden" aria-label="Mobile">
          {ready && user ? (
            <>
              <p className="truncate px-3 py-2 text-sm text-zinc-500">{user.email}</p>
              <Link href="/websites" className={linkCls} onClick={() => setOpen(false)}>Websites</Link>
              <Link href="/billing" className={linkCls} onClick={() => setOpen(false)}>Billing</Link>
              {user.role === "admin" && (
                <Link href="/admin" className={linkCls} onClick={() => setOpen(false)}>Admin</Link>
              )}
              <Link href="/dashboard" className={ctaCls + " mt-1 w-full justify-center"} onClick={() => setOpen(false)}>
                Dashboard
              </Link>
              <button onClick={() => { setOpen(false); logout(); }} className={`${linkCls} mt-1 w-full text-left`}>
                Log out
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className={linkCls} onClick={() => setOpen(false)}>Log in</Link>
              <Link href="/signup" className={ctaCls + " mt-1 w-full justify-center"} onClick={() => setOpen(false)}>
                Sign up
              </Link>
            </>
          )}
        </nav>
      )}
    </header>
  );
}
