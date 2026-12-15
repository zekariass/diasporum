"use client";

import { useActionState } from "react";
import { releaseEarnings, requeue } from "@/app/admin-console/(dashboard)/shop-finance/actions";
import {
  resolveItem,
  startRun,
} from "@/app/admin-console/(dashboard)/reconciliation/actions";
import type { FinanceState } from "@/lib/shop-finance/state";
import { BTN_GHOST, BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

/** Puts a failed seller transfer back in the queue. */
export function RequeueButton({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(requeue, {});
  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className={BTN_GHOST}>
        {pending ? "Requeueing…" : "Requeue"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

/**
 * Early release of one seller order's held earnings. The backend refuses while a chargeback,
 * buyer case or return is open (EARNINGS_HELD_*); the message says which.
 */
export function ReleaseEarlyForm() {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(releaseEarnings, {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm("Release this order's earnings to the seller now?")) e.preventDefault();
      }}
      className="space-y-3"
    >
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Seller order ID</span>
        <input name="sellerOrderId" required className={`${FIELD} mt-1 block w-full font-mono`} placeholder="00000000-0000-0000-0000-000000000000" />
      </label>
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Reason (recorded, at least 10 characters)</span>
        <textarea name="reason" rows={2} required minLength={10} maxLength={1000} className={`${FIELD} mt-1 block w-full resize-y`} />
      </label>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Releasing…" : "Release earnings"}
      </button>
    </form>
  );
}

/** Starts an internal-ledger reconciliation over a UTC window. */
export function RunReconciliationForm() {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(startRun, {});
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3">
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">From (UTC)</span>
        <input type="datetime-local" name="from" required className={`${FIELD} mt-1 block`} />
      </label>
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">To (UTC)</span>
        <input type="datetime-local" name="to" required className={`${FIELD} mt-1 block`} />
      </label>
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Running…" : "Run reconciliation"}
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

/** Marks a reconciliation exception as handled. */
export function ResolveItemForm({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(resolveItem, {});
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input
        name="note"
        required
        minLength={10}
        maxLength={1000}
        placeholder="Resolution note (at least 10 characters)"
        aria-label="Resolution note"
        className={`${FIELD} min-w-64 flex-1 py-1.5`}
      />
      <button type="submit" disabled={pending} className={BTN_GHOST}>
        {pending ? "Saving…" : "Resolve"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
