"use client";

import { useActionState, useState } from "react";
import { markFailed, markPaid } from "@/app/admin-console/(dashboard)/manual-payouts/actions";
import { formatDateTime, formatMinor, humanize } from "@/lib/ads/format";
import type { FinanceState } from "@/lib/shop-finance/state";
import { NOTE_MAX, REFERENCE_MAX } from "@/lib/shop-finance/validate";
import type { ManualPayoutRow } from "@/lib/shop-finance/types";
import { Badge, Mono } from "./ui";
import { BTN_DANGER, BTN_GHOST, BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";
import { RevealDetails } from "./reveal-details";

/** Payouts waiting for finance staff, oldest first. Details are masked until revealed on click. */
export function ManualPayoutsQueue({ payouts }: { payouts: ManualPayoutRow[] }) {
  return (
    <ul className="space-y-4">
      {payouts.map((p) => (
        <li key={p.id}>
          <PayoutCard payout={p} />
        </li>
      ))}
    </ul>
  );
}

function PayoutCard({ payout: p }: { payout: ManualPayoutRow }) {
  const [mode, setMode] = useState<"paid" | "failed" | null>(null);
  const verified = p.account_status === "VERIFIED";

  return (
    <article className="space-y-4 rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-ink">{formatMinor(p.amount_minor, p.currency)}</p>
          <p className="text-sm text-ink-soft">
            {p.seller_name} · {humanize(p.destination_type)} · {p.destination_country}
          </p>
          <p className="mt-0.5 text-sm text-muted">{p.destination_label}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={verified ? "success" : "warning"}>Account {humanize(p.account_status).toLowerCase()}</Badge>
          <Badge>{humanize(p.payout_type)}</Badge>
        </div>
      </div>
      <p className="text-xs text-muted">
        Queued {formatDateTime(p.created_at)} · payout <Mono>{p.id}</Mono>
      </p>

      <RevealDetails payoutAccountId={p.payee_payout_account_id} />

      {!verified && (
        <p className="text-sm text-amber-800">
          The destination account is not verified. Verify it under Payee accounts before paying.
        </p>
      )}

      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
        <button
          type="button"
          className={mode === "paid" ? BTN_PRIMARY : BTN_GHOST}
          aria-expanded={mode === "paid"}
          onClick={() => setMode(mode === "paid" ? null : "paid")}
        >
          Mark paid
        </button>
        <button
          type="button"
          className={mode === "failed" ? BTN_DANGER : BTN_GHOST}
          aria-expanded={mode === "failed"}
          onClick={() => setMode(mode === "failed" ? null : "failed")}
        >
          Mark failed
        </button>
      </div>
      {mode === "paid" && <PaidForm payout={p} />}
      {mode === "failed" && <FailedForm payout={p} />}
    </article>
  );
}

function PaidForm({ payout: p }: { payout: ManualPayoutRow }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(markPaid, {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm(`Confirm you paid ${formatMinor(p.amount_minor, p.currency)} to ${p.seller_name}? This is recorded in the ledger.`)) {
          e.preventDefault();
        }
      }}
      className="space-y-3"
    >
      <input type="hidden" name="id" value={p.id} />
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Payment reference (bank or mobile-money transaction ID)</span>
        <input name="reference" required minLength={3} maxLength={REFERENCE_MAX} className={`${FIELD} mt-1 block w-full`} />
      </label>
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Note (optional)</span>
        <textarea name="note" rows={2} maxLength={NOTE_MAX} className={`${FIELD} mt-1 block w-full resize-y`} />
      </label>
      <FormMessage state={state} />
      <button type="submit" disabled={pending || Boolean(state.done)} className={BTN_PRIMARY}>
        {pending ? "Saving…" : "Confirm paid"}
      </button>
    </form>
  );
}

function FailedForm({ payout: p }: { payout: ManualPayoutRow }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(markFailed, {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm("Mark this payout as failed? The reserved money becomes available to the seller again.")) {
          e.preventDefault();
        }
      }}
      className="space-y-3"
    >
      <input type="hidden" name="id" value={p.id} />
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Why did it fail? (recorded, at least 5 characters)</span>
        <textarea name="reason" rows={2} required minLength={5} maxLength={NOTE_MAX} className={`${FIELD} mt-1 block w-full resize-y`} />
      </label>
      <label className="flex items-start gap-2 text-sm text-ink-soft">
        <input type="checkbox" name="rejectAccount" className="mt-1" />
        <span>
          Also reject this payout account — the seller must register new details before any further payout.
        </span>
      </label>
      <FormMessage state={state} />
      <button type="submit" disabled={pending || Boolean(state.done)} className={BTN_DANGER}>
        {pending ? "Saving…" : "Confirm failed"}
      </button>
    </form>
  );
}
