"use client";

import { useActionState } from "react";
import { approveCorridorAction, createCorridorAction } from "@/app/admin-console/(dashboard)/payment-corridors/actions";
import { NOTES_MAX, REFERENCE_MAX } from "@/lib/payment-routes/validate";
import type { FinanceState } from "@/lib/shop-finance/state";
import { BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";
import type { Option } from "./route-form";

/** Creates a corridor. It always settles in its own currency (no FX) and starts inactive and unapproved. */
export function CorridorForm({ markets, countries }: { markets: Option[]; countries: Option[] }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(createCorridorAction, {});
  return (
    <form action={formAction} className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Buyers shop in (market)</span>
          <select name="marketCountryId" required defaultValue="" className={`${FIELD} mt-1 block max-w-64`}>
            <option value="">Choose…</option>
            {markets.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Sellers are paid out in</span>
          <select name="payeeCountryId" required defaultValue="" className={`${FIELD} mt-1 block max-w-64`}>
            <option value="">Choose…</option>
            {countries.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Currency</span>
          <input name="transactionCurrency" required maxLength={3} placeholder="GBP" className={`${FIELD} mt-1 block w-24 uppercase`} />
        </label>
        <label className="min-w-56 flex-1">
          <span className="text-xs font-medium text-ink-soft">Notes (optional)</span>
          <input name="notes" maxLength={NOTES_MAX} className={`${FIELD} mt-1 block w-full`} />
        </label>
      </div>
      <p className="text-xs text-muted">
        The money is collected and paid out in this one currency, with no conversion: Diasporum books no FX. The corridor is
        created inactive and unapproved. Corridors can&apos;t be edited; to change one, create a new corridor.
      </p>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Creating…" : "Create corridor"}
      </button>
    </form>
  );
}

/** Records the compliance approval of a corridor. Approving does not activate it. */
export function ApproveCorridorForm({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(approveCorridorAction, {});
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={id} />
      <label className="min-w-56 flex-1">
        <span className="text-xs font-medium text-ink-soft">Compliance reference (ticket, licence or legal-review ID)</span>
        <input name="complianceReference" required minLength={3} maxLength={REFERENCE_MAX} className={`${FIELD} mt-1 block w-full`} />
      </label>
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Saving…" : "Record approval"}
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
