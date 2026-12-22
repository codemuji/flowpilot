"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";

interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  isDisabled: boolean;
  plan: string;
  websites: number;
  createdAt: string;
}

export default function AdminPage() {
  const { ready, user, apiDown, apiAuth } = useAuth();
  const router = useRouter();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toggling, setToggling] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    const r = await apiAuth<{ users: AdminUser[] }>("/admin/users");
    if (r.ok) {
      setUsers(r.data.users);
      setError("");
    } else {
      setError((r.data as { error?: string }).error || "Could not load users");
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!ready) return;
    // API unreachable ≠ logged out — run load() so the page shows the
    // "unreachable" error instead of bouncing to /login.
    if (apiDown) {
      const t = setTimeout(() => void load(), 0);
      return () => clearTimeout(t);
    }
    if (!user) router.replace("/login");
    else if (user.role !== "admin") router.replace("/dashboard");
    else {
      const t = setTimeout(() => void load(), 0);
      return () => clearTimeout(t);
    }
  }, [ready, user, apiDown, router, load]);

  async function toggle(u: AdminUser) {
    if (u.id === user?.id) return;
    setToggling((m) => ({ ...m, [u.id]: true }));
    const r = await apiAuth<{ user: { isDisabled: boolean } }>(`/admin/users/${u.id}`, {
      method: "PATCH",
      body: JSON.stringify({ isDisabled: !u.isDisabled }),
    });
    setToggling((m) => ({ ...m, [u.id]: false }));
    if (r.ok) await load();
    else setError((r.data as { error?: string }).error || "Could not update user");
  }

  if (!ready || loading || user?.role !== "admin") {
    return (
      <main className="flex flex-1 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-300 border-t-indigo-600" />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-2xl font-semibold text-zinc-900">Admin — users</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Disable blocks login and refresh-token rotation immediately.
      </p>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      <div className="mt-6 overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-zinc-200 text-left text-xs uppercase text-zinc-500">
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Plan</th>
              <th className="px-4 py-3">Sites</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {users.map((u) => (
              <tr key={u.id} className={u.isDisabled ? "opacity-60" : ""}>
                <td className="px-4 py-3">
                  <p className="font-medium text-zinc-900">{u.name}</p>
                  <p className="text-xs text-zinc-500">{u.email}</p>
                </td>
                <td className="px-4 py-3 text-zinc-600">{u.role}</td>
                <td className="px-4 py-3 capitalize text-zinc-600">{u.plan}</td>
                <td className="px-4 py-3 text-zinc-600">{u.websites}</td>
                <td className="px-4 py-3">
                  {u.isDisabled ? (
                    <span className="rounded bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">disabled</span>
                  ) : (
                    <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">active</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  {u.role === "admin" ? (
                    <span className="text-xs text-zinc-400">—</span>
                  ) : (
                    <button
                      onClick={() => toggle(u)}
                      disabled={toggling[u.id] || u.id === user.id}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
                        u.isDisabled
                          ? "border border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                          : "border border-red-300 text-red-700 hover:bg-red-50"
                      }`}
                    >
                      {u.isDisabled ? "Enable" : "Disable"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {users.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-zinc-500">No users found.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="mt-4 text-xs text-zinc-400">
        Signed in as {user.email} · <Link href="/dashboard" className="text-indigo-600 hover:underline">Back to dashboard</Link>
      </p>
    </main>
  );
}
