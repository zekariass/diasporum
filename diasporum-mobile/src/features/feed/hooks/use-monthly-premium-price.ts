/** Cheapest monthly plan price the member can buy, formatted; null when unknown. */
import { useEffect, useState } from "react";
import { useBillingApi } from "@/features/billing/hooks/use-billing-api";
import { formatAmount } from "@/features/billing/utils/billing-format";

export function useMonthlyPremiumPrice(enabled: boolean): string | null {
  const billing = useBillingApi();
  const [price, setPrice] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || price) return;
    let cancelled = false;
    Promise.resolve(billing.options?.())
      .then((view) => {
        const monthly = (view?.options ?? [])
          .filter((o) => o.billingInterval === "MONTH" && o.intervalCount === 1 && o.amount > 0)
          .sort((a, b) => a.amount - b.amount)[0];
        if (!cancelled && monthly) setPrice(formatAmount(monthly.amount, monthly.currencyCode));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [billing, enabled, price]);
  return price;
}
