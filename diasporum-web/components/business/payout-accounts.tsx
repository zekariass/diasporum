"use client";

import { useEffect, useState, useTransition } from "react";
import { openSetup } from "@/app/business/[account]/money/accounts/actions";
import type { ActionState } from "./action-form";
import { Notice, PRIMARY, SECONDARY } from "./ui";
import { useChange } from "./use-change";

/** Puts one payout account before the others, or removes it after asking once more. */
export function AccountButtons({ name, prefer, remove, detail }: {
  name: string;
  /** Left out when it is first already, or can't be paid to yet. */
  prefer?: () => Promise<ActionState>;
  remove: () => Promise<ActionState>;
  /** What removing it means. */
  detail: string;
}) {
  const [asking, setAsking] = useState(false);
  const { error, busy, run } = useChange();
  return (
    <div className="flex flex-col gap-3">
      {asking && <p className="text-sm leading-[22px] text-ink-soft"><strong className="text-ink">Remove this account?</strong> {detail}</p>}
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        {asking ? (
          <>
            <button type="button" disabled={busy} onClick={() => run(remove, () => setAsking(false))} className={`${PRIMARY} border-rose-700! bg-rose-700! hover:bg-rose-800!`}>
              {busy ? "Removing…" : "Remove"}<span className="sr-only"> {name}</span>
            </button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} className={SECONDARY}>Keep it</button>
          </>
        ) : (
          <>
            {prefer && <button type="button" disabled={busy} onClick={() => run(prefer)} className={SECONDARY}>{busy ? "Saving…" : "Use first"}<span className="sr-only"> {name}</span></button>}
            <button type="button" disabled={busy} onClick={() => setAsking(true)} className={SECONDARY}>Remove<span className="sr-only"> {name}</span></button>
          </>
        )}
      </div>
    </div>
  );
}

/** Goes to the payment company's own page, which comes back here. */
export function SetupButton({ shopId, label, primary }: { shopId: string; label: string; primary: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [starting, start] = useTransition();

  // The browser's Back button may show this page as it was left.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => e.persisted && setLeaving(false);
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);

  function open() {
    setError(null);
    start(async () => {
      const result = await openSetup(shopId);
      start(() => {
        if (result.url) {
          setLeaving(true);
          window.location.assign(result.url);
        } else setError(result.error ?? "That didn't work. Try again.");
      });
    });
  }

  const busy = starting || leaving;
  return (
    <>
      <button type="button" disabled={busy} onClick={open} className={primary ? PRIMARY : SECONDARY}>{busy ? "Opening…" : label}</button>
      {error && <div className="basis-full"><Notice tone="red" role="alert">{error}</Notice></div>}
    </>
  );
}
