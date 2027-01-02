"use client";

import { useRef, useState } from "react";
import { askForPayout } from "@/app/business/[account]/money/actions";
import { Notice, PRIMARY, SELECT } from "./ui";
import { useChange } from "./use-change";

/** Asks for the money of one event. */
export function AskForPayout({ eventId, amount, accounts }: { eventId: string; amount: string; accounts: { id: string; label: string }[] }) {
  const [account, setAccount] = useState(accounts[0].id);
  const key = useRef<string | null>(null);
  const { error, busy, run } = useChange();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        key.current ??= crypto.randomUUID();
        const sent = key.current;
        run(() => askForPayout(eventId, account, sent));
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-0 flex-[1_1_220px] flex-col gap-1.5 text-sm font-medium text-ink-soft">
          Pay it to
          <select
            value={account}
            onChange={(e) => {
              key.current = null;
              setAccount(e.target.value);
            }}
            className={SELECT}
          >
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </label>
        <button type="submit" disabled={busy} className={PRIMARY}>{busy ? "Asking…" : `Ask for ${amount}`}</button>
      </div>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
    </form>
  );
}
