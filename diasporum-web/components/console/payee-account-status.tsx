"use client";

import { useActionState } from "react";
import { changePayeeStatus } from "@/app/admin-console/(dashboard)/payee-accounts/actions";
import { humanize } from "@/lib/ads/format";
import type { FinanceState } from "@/lib/shop-finance/state";
import { PAYEE_STATUSES } from "@/lib/shop-finance/types";
import { BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

/** Verify / reject / restrict a payee payout account. A reason is required and audited. */
export function PayeeAccountStatus({ id, current }: { id: string; current: string }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(changePayeeStatus, {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        const status = new FormData(e.currentTarget).get("status");
        if (status === "VERIFIED" && !window.confirm("Verify this account? Payouts will be paid to its details.")) {
          e.preventDefault();
        }
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <input type="hidden" name="id" value={id} />
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Set status</span>
        <select name="status" defaultValue={current === "PENDING_VERIFICATION" ? "VERIFIED" : current} className={`${FIELD} mt-1 block`}>
          {PAYEE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </select>
      </label>
      <label className="min-w-56 flex-1">
        <span className="text-xs font-medium text-ink-soft">Reason (e.g. how the details were checked)</span>
        <input name="reason" required minLength={3} maxLength={1000} className={`${FIELD} mt-1 block w-full`} />
      </label>
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Saving…" : "Save status"}
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
