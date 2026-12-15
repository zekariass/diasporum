"use client";

import { useActionState } from "react";
import { saveSettlementCurrencies } from "@/app/admin-console/(dashboard)/provider-accounts/actions";
import type { FinanceState } from "@/lib/shop-finance/state";
import { BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

/** Declares the currencies a provider account settles without FX (comma separated). */
export function SettlementCurrenciesForm({ id, currencies }: { id: string; currencies: string[] | null }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(saveSettlementCurrencies, {});
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={id} />
      <label className="min-w-56 flex-1">
        <span className="text-xs font-medium text-ink-soft">Settlement currencies (e.g. GBP, USD, EUR)</span>
        <input name="currencies" required defaultValue={(currencies ?? []).join(", ")} className={`${FIELD} mt-1 block w-full`} />
      </label>
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Saving…" : "Save currencies"}
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
