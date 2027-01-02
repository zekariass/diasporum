"use client";

import { useState } from "react";
import type { ActionState } from "./action-form";
import { Notice, PRIMARY, SECONDARY } from "./ui";
import { useChange } from "./use-change";

/** A small action in a list that asks once more before it runs. */
export function AskFirst({ label, busyLabel, question, detail, action }: {
  label: string;
  busyLabel: string;
  question: string;
  detail: string;
  action: () => Promise<ActionState>;
}) {
  const [asking, setAsking] = useState(false);
  const { error, busy, run } = useChange();
  if (!asking) {
    return <button type="button" onClick={() => setAsking(true)} className="min-h-11 basis-full text-left text-sm font-semibold text-rose-700 hover:underline">{label}</button>;
  }
  return (
    <div className="flex basis-full flex-col gap-3">
      <p className="text-sm leading-[22px] text-ink-soft"><strong className="text-ink">{question}</strong> {detail}</p>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => run(action, () => setAsking(false))} className={`${PRIMARY} border-rose-700! bg-rose-700! hover:bg-rose-800!`}>{busy ? busyLabel : label}</button>
        <button type="button" disabled={busy} onClick={() => setAsking(false)} className={SECONDARY}>Keep it</button>
      </div>
    </div>
  );
}
