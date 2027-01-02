"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ActionState } from "./action-form";
import { Notice, PRIMARY, SECONDARY } from "./ui";
import { useChange } from "./use-change";

/** Ends or deletes something after asking once more. */
export function RemoveButton({ label, busyLabel, question, detail, note, action, next }: {
  label: string;
  busyLabel: string;
  question: string;
  detail: string;
  /** Next to the first button. */
  note?: string;
  action: () => Promise<ActionState>;
  /** The page to show afterwards. */
  next: string;
}) {
  const [asking, setAsking] = useState(false);
  const { error, busy, run } = useChange();
  const router = useRouter();
  if (!asking) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        {note && <p className="flex-[1_1_260px] text-[13px] leading-[18px] text-muted">{note}</p>}
        <button type="button" onClick={() => setAsking(true)} className={SECONDARY}>{label}</button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 className="text-[15px] font-semibold text-ink">{question}</h3>
      <p className="text-sm leading-[22px] text-ink-soft">{detail}</p>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => run(action, () => router.replace(next, { scroll: false }))}
          className={`${PRIMARY} border-rose-700! bg-rose-700! hover:bg-rose-800!`}
        >
          {busy ? busyLabel : label}
        </button>
        <button type="button" disabled={busy} onClick={() => setAsking(false)} className={SECONDARY}>Keep it</button>
      </div>
    </div>
  );
}
