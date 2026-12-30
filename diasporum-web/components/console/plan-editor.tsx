"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import {
  addPrice,
  assignBusinessPlan,
  retirePrice,
  saveFeature,
  savePlan,
} from "@/app/admin-console/(dashboard)/billing/actions";
import { featureSummary, termLabel } from "@/lib/billing/plans";
import type { BusinessPlan, Plan, PlanFeature, PlanPrice } from "@/lib/billing/types";
import type { FinanceState } from "@/lib/shop-finance/state";
import type { CountryView } from "@/lib/taxonomy/types";
import { BTN_GHOST, BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

/** Submits without React's automatic form reset, so typed values stay when saving fails. */
function useSaveForm(action: (state: FinanceState, data: FormData) => Promise<FinanceState>) {
  const [state, dispatch, pending] = useActionState<FinanceState, FormData>(action, {});
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => dispatch(data));
  };
  return { state, pending, onSubmit };
}

const LABEL = "text-xs font-medium text-ink-soft";

export function PlanDetailsForm({ plan }: { plan: Plan }) {
  const { state, pending, onSubmit } = useSaveForm(savePlan);
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input type="hidden" name="planKey" value={plan.planKey} />
      <div className="grid gap-4 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <label className="block">
          <span className={LABEL}>Name members see</span>
          <input name="displayName" required defaultValue={plan.displayName} className={`${FIELD} mt-1 block w-full`} />
        </label>
        <label className="block">
          <span className={LABEL}>Description</span>
          <input name="description" defaultValue={plan.description ?? ""} className={`${FIELD} mt-1 block w-full`} />
        </label>
      </div>
      {plan.free ? (
        <input type="hidden" name="onSale" value="on" />
      ) : (
        <label className="flex items-start gap-2.5 text-sm text-ink">
          <input type="checkbox" name="onSale" defaultChecked={plan.onSale} className="mt-0.5 size-4 accent-brand-600" />
          <span>
            On sale
            <span className="block text-xs text-muted">
              Switched off, nobody new can buy it. People who already have it keep it.
            </span>
          </span>
        </label>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={BTN_PRIMARY}>
          {pending ? "Saving…" : "Save plan"}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function FeatureForm({ planKey, feature }: { planKey: string; feature: PlanFeature }) {
  const { state, pending, onSubmit } = useSaveForm(saveFeature);
  return (
    <details className="group px-5 py-3.5">
      <summary className="flex cursor-pointer list-none items-center gap-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink">{feature.displayName}</span>
          {feature.description && <span className="block text-xs text-muted">{feature.description}</span>}
        </span>
        <span className={`shrink-0 text-sm tabular-nums ${feature.enabled ? "font-medium text-ink" : "text-muted"}`}>
          {featureSummary(feature)}
        </span>
        <span className="shrink-0 text-xs font-semibold text-brand-700 group-open:hidden">Edit</span>
        <span className="hidden shrink-0 text-xs font-semibold text-muted group-open:inline">Close</span>
      </summary>
      <form onSubmit={onSubmit} className="mt-4 flex flex-wrap items-end gap-4 border-t border-line pt-4">
        <input type="hidden" name="planKey" value={planKey} />
        <input type="hidden" name="featureKey" value={feature.featureKey} />
        <input type="hidden" name="limitRequired" value={String(feature.limitRequired)} />
        <label className="flex items-center gap-2 pb-2 text-sm text-ink">
          <input type="checkbox" name="enabled" defaultChecked={feature.enabled} className="size-4 accent-brand-600" />
          Included
        </label>
        {feature.kind !== "SWITCH" && (
          <label className="block">
            <span className={LABEL}>{feature.limitRequired ? "Limit" : "Limit (blank for none)"}</span>
            <input
              name="limit"
              inputMode="numeric"
              defaultValue={feature.quantityLimit ?? ""}
              className={`${FIELD} mt-1 block w-32`}
            />
          </label>
        )}
        {feature.kind === "QUOTA" && (
          <label className="block">
            <span className={LABEL}>Starts again every</span>
            <select
              name="resetPeriod"
              defaultValue={feature.resetPeriod ?? "MONTH"}
              className={`${FIELD} mt-1 block w-32`}
            >
              <option value="DAY">Day</option>
              <option value="WEEK">Week</option>
              <option value="MONTH">Month</option>
              <option value="YEAR">Year</option>
            </select>
          </label>
        )}
        {feature.settings.map((s) => (
          <label key={s.name} className="block">
            <span className={LABEL}>{s.label}</span>
            <input
              name={`setting.${s.name}`}
              type="number"
              min={s.min}
              max={s.max}
              required
              defaultValue={s.value}
              className={`${FIELD} mt-1 block w-32`}
            />
          </label>
        ))}
        <button type="submit" disabled={pending} className={BTN_PRIMARY}>
          {pending ? "Saving…" : "Save"}
        </button>
        <FormMessage state={state} />
      </form>
    </details>
  );
}

export function PriceRow({ price }: { price: PlanPrice }) {
  const { state, pending, onSubmit } = useSaveForm(retirePrice);
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">
          <span className="tabular-nums">
            {price.currencyCode} {Number(price.amount).toFixed(2)}
          </span>
          <span className="ml-2 font-normal text-ink-soft">{termLabel(price).toLowerCase()}</span>
        </p>
        <p className="text-xs text-muted">
          {price.countryName ?? "All other countries"}
          {" · "}
          {price.billingArrangement === "RECURRING" ? "Renews by itself" : "Paid once for the term"}
          {price.storeProductId ? ` · Store product ${price.storeProductId}` : ""}
        </p>
      </div>
      <form
        onSubmit={(e) => {
          if (window.confirm("Retire this price? Nobody new can choose it. People already paying it keep it.")) onSubmit(e);
          else e.preventDefault();
        }}
        className="flex items-center gap-3"
      >
        <FormMessage state={state} />
        <input type="hidden" name="id" value={price.id} />
        <button type="submit" disabled={pending} className={BTN_GHOST}>
          {pending ? "Retiring…" : "Retire"}
        </button>
      </form>
    </li>
  );
}

export function AddPriceForm({ planKey, countries }: { planKey: string; countries: CountryView[] }) {
  const { state, pending, onSubmit } = useSaveForm(addPrice);
  return (
    <form onSubmit={onSubmit} className="space-y-4 border-t border-line p-5">
      <input type="hidden" name="planKey" value={planKey} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className={LABEL}>Country</span>
          <select name="countryId" defaultValue="" className={`${FIELD} mt-1 block w-56`}>
            <option value="">All other countries</option>
            {countries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>Price</span>
          <input name="amount" required inputMode="decimal" placeholder="4.99" className={`${FIELD} mt-1 block w-28`} />
        </label>
        <label className="block">
          <span className={LABEL}>Currency</span>
          <input name="currencyCode" required maxLength={3} placeholder="GBP" className={`${FIELD} mt-1 block w-24 uppercase`} />
        </label>
        <label className="block">
          <span className={LABEL}>Term</span>
          <select name="term" defaultValue="MONTH:1" className={`${FIELD} mt-1 block w-36`}>
            <option value="MONTH:1">Every month</option>
            <option value="YEAR:1">Every year</option>
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>Payment</span>
          <select name="billingArrangement" defaultValue="RECURRING" className={`${FIELD} mt-1 block w-52`}>
            <option value="RECURRING">Renews by itself</option>
            <option value="PREPAID">Paid once for the term</option>
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>Store product ID (optional)</span>
          <input name="storeProductId" maxLength={200} className={`${FIELD} mt-1 block w-56`} />
        </label>
        <button type="submit" disabled={pending} className={BTN_PRIMARY}>
          {pending ? "Adding…" : "Add price"}
        </button>
      </div>
      <p className="text-xs text-muted">
        On iPhone and Android the store charges its own price, so set the same amount in App Store Connect and Google
        Play. The store product ID links the two.
      </p>
      <FormMessage state={state} />
    </form>
  );
}

export function BusinessPlanRow({ business, plans }: { business: BusinessPlan; plans: Plan[] }) {
  const { state, pending, onSubmit } = useSaveForm(assignBusinessPlan);
  return (
    <li className="px-5 py-4">
      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <input type="hidden" name="id" value={business.businessAccountId} />
        <div className="min-w-48 flex-1">
          <p className="text-sm font-medium text-ink">{business.businessName}</p>
          <p className="text-xs text-muted">
            {business.planName}
            {business.endsAt ? ` until ${business.endsAt.slice(0, 10)}` : ""}
          </p>
        </div>
        <label className="block">
          <span className={LABEL}>Plan</span>
          <select name="planKey" defaultValue={business.planKey} className={`${FIELD} mt-1 block w-48`}>
            {plans.map((p) => (
              <option key={p.planKey} value={p.planKey}>
                {p.displayName}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>Last day (blank for no end)</span>
          <input name="endsAt" type="date" defaultValue={business.endsAt?.slice(0, 10) ?? ""} className={`${FIELD} mt-1 block`} />
        </label>
        <button type="submit" disabled={pending} className={BTN_PRIMARY}>
          {pending ? "Saving…" : "Change plan"}
        </button>
      </form>
      <div className="mt-2">
        <FormMessage state={state} />
      </div>
    </li>
  );
}
