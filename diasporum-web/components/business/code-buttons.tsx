"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ActionState } from "./action-form";
import { Notice, PRIMARY, SECONDARY } from "./ui";
import { useChange } from "./use-change";

/** Copy, change, pause or turn back on. `here` is the address with this code open, so that it stays open when it moves to another tab. */
export function CodeButtons({ code, here, editHref, turn }: {
  code: string;
  here: string;
  editHref: string | null;
  /** Null when the code can't be paused or turned on any more, or not by this person. */
  turn: { on: boolean; action: () => Promise<ActionState> } | null;
}) {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");
  const { error, busy, run } = useChange();
  const router = useRouter();
  useEffect(() => {
    if (copied !== "yes") return;
    const timer = setTimeout(() => setCopied("no"), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    // Without HTTPS there is no clipboard.
    Promise.resolve().then(() => navigator.clipboard.writeText(code)).then(() => setCopied("yes"), () => setCopied("failed"));
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copy} className={SECONDARY}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mr-2 size-[18px]" aria-hidden="true"><path d="M9 9h10v11H9V9Zm-4 6V4h10" /></svg>
          <span aria-live="polite">{copied === "yes" ? "Copied" : "Copy code"}</span>
        </button>
        {editHref && <Link href={editHref} className={SECONDARY}>Change</Link>}
        {turn && (
          <button type="button" disabled={busy} onClick={() => run(turn.action, () => router.replace(here, { scroll: false }))} className={turn.on ? PRIMARY : SECONDARY}>
            {busy ? "Saving…" : turn.on ? "Turn back on" : "Pause"}
          </button>
        )}
      </div>
      {copied === "failed" && <Notice role="status">Your browser doesn&apos;t allow copying here. Select the code and copy it yourself.</Notice>}
      {error && <Notice tone="red" role="alert">{error}</Notice>}
    </div>
  );
}
