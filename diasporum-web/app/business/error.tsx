"use client";

import { useEffect } from "react";
import { PRIMARY } from "@/components/business/ui";

/** Unexpected failures. Known problems are shown next to what caused them. */
export default function BusinessError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = typeof error === "object" && error && "digest" in error ? String(error.digest) : null;
  return (
    <div className="px-5 py-16 sm:px-8">
      <div className="mx-auto max-w-md rounded-2xl border border-line bg-white p-8 text-center">
        <h1 className="text-xl font-bold text-ink">This page didn&apos;t load</h1>
        <p className="mt-2 text-sm text-muted">Something went wrong on our side. Try again in a moment.</p>
        {digest && <p className="mt-2 text-xs text-muted">Reference {digest}</p>}
        <button type="button" onClick={() => retry()} className={`mt-6 ${PRIMARY}`}>
          Try again
        </button>
      </div>
    </div>
  );
}
