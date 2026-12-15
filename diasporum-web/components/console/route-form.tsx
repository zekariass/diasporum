"use client";

import { useActionState } from "react";
import {
  createCollectionRouteAction,
  createPayoutRouteAction,
} from "@/app/admin-console/(dashboard)/payment-routes/actions";
import { humanize } from "@/lib/ads/format";
import { DESTINATION_TYPES, type RouteKind } from "@/lib/payment-routes/types";
import { PRIORITY_DEFAULT, PRIORITY_MAX } from "@/lib/payment-routes/validate";
import type { FinanceState } from "@/lib/shop-finance/state";
import { BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

export interface Option {
  value: string;
  label: string;
}

/** Common payment methods; any code is accepted (a capability must exist for it to activate). */
const METHOD_SUGGESTIONS = ["CARD", "APPLE_PAY", "GOOGLE_PAY", "BANK_TRANSFER", "MOBILE_MONEY", "MPESA", "TELEBIRR"];

/**
 * Create form for a collection (buyer pays) or payout (seller is paid) route. New routes start
 * inactive; the activation step is where the backend checks the provider account, its verified
 * capability and its settlement currencies.
 */
export function RouteForm({
  kind,
  markets,
  countries,
  accounts,
}: {
  kind: RouteKind;
  /** Countries that run a shop market (a collection route's market must be one). */
  markets: Option[];
  countries: Option[];
  accounts: Option[];
}) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(
    kind === "collection" ? createCollectionRouteAction : createPayoutRouteAction,
    {},
  );
  const collection = kind === "collection";
  return (
    <form action={formAction} className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {collection ? (
          <>
            <Select name="marketCountryId" label="Market (where buyers shop)" required options={markets} />
            <Select name="buyerCountryId" label="Buyers living in (optional)" options={countries} blank="Any buyer of the market" />
          </>
        ) : (
          <Select name="payeeCountryId" label="Sellers paid out in" required options={countries} />
        )}
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Currency</span>
          <input name="currencyCode" required maxLength={3} placeholder="GBP" className={`${FIELD} mt-1 block w-24 uppercase`} />
        </label>
        {collection ? (
          <label className="block">
            <span className="text-xs font-medium text-ink-soft">Payment method</span>
            <input name="paymentMethod" required list="payment-method-suggestions" placeholder="CARD" className={`${FIELD} mt-1 block w-44 uppercase`} />
            <datalist id="payment-method-suggestions">
              {METHOD_SUGGESTIONS.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
        ) : (
          <Select
            name="destinationType"
            label="Paid to"
            required
            options={DESTINATION_TYPES.map((t) => ({ value: t, label: humanize(t) }))}
          />
        )}
        <Select name="providerAccountId" label="Provider account" required options={accounts} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Priority (lower is tried first)</span>
          <input name="priority" inputMode="numeric" placeholder={String(PRIORITY_DEFAULT)} className={`${FIELD} mt-1 block w-32`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Minimum amount (optional)</span>
          <input name="minAmount" inputMode="decimal" className={`${FIELD} mt-1 block w-36`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Maximum amount (optional)</span>
          <input name="maxAmount" inputMode="decimal" className={`${FIELD} mt-1 block w-36`} />
        </label>
      </div>
      <p className="text-xs text-muted">
        {collection
          ? "Buyers are offered the route with the lowest priority number for each payment method. "
          : "Sellers are paid through the route with the lowest priority number that matches their payout account. "}
        Priority is 0 to {PRIORITY_MAX.toLocaleString("en-GB")}; amounts are in the route&apos;s currency, for example 25.00.
        The route is created inactive. Routes can&apos;t be edited: to change priority or limits, create a new route and deactivate the old one.
      </p>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Creating…" : "Create route"}
      </button>
    </form>
  );
}

function Select({
  name,
  label,
  options,
  required,
  blank,
}: {
  name: string;
  label: string;
  options: Option[];
  required?: boolean;
  blank?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-ink-soft">{label}</span>
      <select name={name} required={required} defaultValue="" className={`${FIELD} mt-1 block max-w-64`}>
        <option value="">{blank ?? "Choose…"}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
