"use client";

import { useState } from "react";

/**
 * Site icon: tries the real favicon (Google's public favicon service),
 * falls back to a letter avatar — never a broken-image box.
 */
export default function SiteAvatar({ url, name, size = 36 }: { url: string; name?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  let domain = "";
  try {
    domain = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname;
  } catch {
    domain = "";
  }
  const letter = (name || domain || "?").trim().charAt(0).toUpperCase();

  if (!failed && domain) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`https://www.google.com/s2/favicons?domain=${domain}&sz=64`}
        alt=""
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className="rounded-lg border border-zinc-200 bg-white object-contain p-1"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      className="flex items-center justify-center rounded-lg bg-indigo-100 font-semibold text-indigo-700"
      style={{ width: size, height: size, fontSize: size * 0.45 }}
      aria-hidden="true"
    >
      {letter}
    </span>
  );
}
