"use client";

import { useEffect } from "react";

/** Unexpected console failures. Expected API errors (403/404/409…) are rendered by the pages. */
export default function ConsoleError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = typeof error === "object" && error && "digest" in error ? String(error.digest) : null;

  return (
    <div className="px-5 py-16 sm:px-8">
      <div className="mx-auto max-w-md rounded-2xl border border-line bg-white p-8 text-center">
        <h1 className="text-xl font-bold text-ink">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted">
          The console couldn&apos;t load this page. If the API is restarting, try again in a moment.
        </p>
        {digest && <p className="mt-2 font-mono text-xs text-slate-400">Ref {digest}</p>}
        <button
          type="button"
          onClick={() => retry()}
          className="mt-6 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
