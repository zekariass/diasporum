"use client";

import { useActionState } from "react";
import { saveMarket } from "@/app/admin-console/(dashboard)/shop-markets/actions";
import { humanize } from "@/lib/ads/format";
import type { FinanceState } from "@/lib/shop-finance/state";
import { MARKET_STATUSES, type MarketSetting } from "@/lib/shop-finance/types";
import { taxLiabilityToForm } from "@/lib/shop-finance/validate";
import { BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

const FLAGS: { name: string; label: string; key: keyof MarketSetting }[] = [
  { name: "buyerCheckoutEnabled", label: "Buyer checkout", key: "buyerCheckoutEnabled" },
  { name: "sellerOnboardingEnabled", label: "Seller onboarding", key: "sellerOnboardingEnabled" },
  { name: "shippingEnabled", label: "Shipping", key: "shippingEnabled" },
  { name: "taxEnabled", label: "Tax", key: "taxEnabled" },
];

/** Edit form for one shop market: status, switches, currencies and who is liable for tax. */
export function MarketForm({ market: m }: { market: MarketSetting }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(saveMarket, {});
  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="countryId" value={m.countryId} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Status</span>
          <select name="marketStatus" defaultValue={m.marketStatus} className={`${FIELD} mt-1 block`}>
            {MARKET_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Default currency</span>
          <input name="defaultCurrency" required maxLength={3} defaultValue={m.defaultCurrency ?? ""} className={`${FIELD} mt-1 block w-24 uppercase`} />
        </label>
        <label className="min-w-48 flex-1">
          <span className="text-xs font-medium text-ink-soft">Supported currencies (comma separated)</span>
          <input name="supportedCurrencies" required defaultValue={m.supportedCurrencies.join(", ")} className={`${FIELD} mt-1 block w-full`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Tax liability</span>
          <select name="taxLiableParty" defaultValue={taxLiabilityToForm(m.taxLiableParty)} className={`${FIELD} mt-1 block`}>
            <option value="AUTO">Automatic (tax provider decides)</option>
            <option value="PLATFORM">Platform</option>
            <option value="SELLER">Seller</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {FLAGS.map((f) => (
          <label key={f.name} className="flex items-center gap-2 text-sm text-ink-soft">
            <input type="checkbox" name={f.name} defaultChecked={Boolean(m[f.key])} />
            {f.label}
          </label>
        ))}
      </div>
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Reason shown when disabled or suspended (optional)</span>
        <input name="disabledReason" defaultValue={m.disabledReason ?? ""} maxLength={500} className={`${FIELD} mt-1 block w-full`} />
      </label>
      <p className="text-xs text-muted">
        A currency newly offered here must be one a platform provider account settles without currency conversion. Tax
        liability applies to new orders only.
      </p>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Saving…" : "Save market"}
      </button>
    </form>
  );
}
