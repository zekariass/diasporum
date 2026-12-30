/** Comparing the terms a plan is sold for: monthly against yearly. */
import { t } from "@/core/i18n";
import type { BillingOption } from "../types/billing-types";
import { formatInterval } from "./billing-format";

export function termMonths(o: Pick<BillingOption, "billingInterval" | "intervalCount">): number | null {
  if (o.billingInterval === "MONTH") return o.intervalCount;
  if (o.billingInterval === "YEAR") return o.intervalCount * 12;
  return null;
}

export function termName(o: Pick<BillingOption, "billingInterval" | "intervalCount">): string {
  const months = termMonths(o);
  if (months === 1) return t("premium.monthly");
  if (months === 12) return t("premium.yearly");
  return formatInterval(o.billingInterval, o.intervalCount);
}

export function perMonth(o: BillingOption): number | null {
  const months = termMonths(o);
  return months ? o.amount / months : null;
}

/** Whole percent saved against paying month by month in the same currency; 0 when nothing is saved. */
export function savingPercent(o: BillingOption, options: readonly BillingOption[]): number {
  const own = perMonth(o);
  const monthly = options.find((x) => termMonths(x) === 1 && x.currencyCode === o.currencyCode);
  if (own == null || !monthly || monthly.amount <= 0 || termMonths(o) === 1) return 0;
  // The nudge keeps an exact 20% from reading as 19 after floating-point division.
  return Math.max(0, Math.floor((1 - own / monthly.amount) * 100 + 1e-6));
}

/** Shortest term first, so the choice always reads monthly → yearly. */
export function byTerm(options: readonly BillingOption[]): BillingOption[] {
  return [...options].sort((a, b) => (termMonths(a) ?? 999) - (termMonths(b) ?? 999));
}
