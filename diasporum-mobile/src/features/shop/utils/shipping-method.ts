/**
 * Shipping-method form → ShippingMethodInput. Mirrors ShippingConfigService.saveMethod: FLAT_RATE and
 * EXTERNAL_CARRIER need a base rate (0 is a valid rate = free; blank is not — BASE_RATE_REQUIRED), and a
 * priced method needs a currency (METHOD_CURRENCY_REQUIRED; for EXTERNAL_CARRIER only once the rate is > 0).
 * Pure so the rules can be tested without the screen.
 */
import type { ShippingMethodInput } from "../types/shop-types";
import { amountStepProblem, toMinor } from "./money-input";

export interface ShippingMethodForm {
  name: string;
  methodType: string;
  /** The shop's market currency (ISO code), "" while it has not loaded. */
  currency: string;
  /** Decimal digits of `currency`. */
  exponent: number;
  baseRate: string;
  perKg: string;
  freeAbove: string;
  maxWeight: string;
  transitMin: string;
  transitMax: string;
}

/** Seller-typed price → minor units, or null when blank / not a number / negative. */
function minorOf(text: string, exponent: number): number | null {
  const minor = toMinor(text, exponent);
  return Number.isFinite(minor) && minor >= 0 ? minor : null;
}

function intOf(text: string): number | null {
  const parsed = parseInt(text, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function shippingMethodInput(f: ShippingMethodForm): { input: ShippingMethodInput } | { error: string } {
  if (!f.name.trim()) return { error: "Name the shipping method." };
  // Rates are charged as they are, so each must be an amount the card provider can take.
  if (f.methodType !== "FREE" && f.methodType !== "SHIPPO_CALCULATED") {
    const rates = [f.baseRate];
    if (f.methodType === "WEIGHT_BASED") rates.push(f.perKg);
    if (f.methodType === "FREE_ABOVE_THRESHOLD") rates.push(f.freeAbove);
    const off = rates.map((t) => amountStepProblem(t, f.currency)).find(Boolean);
    if (off) return { error: off };
  }
  const type = f.methodType;
  const unpriced = type === "FREE" || type === "SHIPPO_CALCULATED";
  const base = minorOf(f.baseRate, f.exponent);
  const perKg = type === "WEIGHT_BASED" ? minorOf(f.perKg, f.exponent) : null;
  const freeAbove = type === "FREE_ABOVE_THRESHOLD" ? minorOf(f.freeAbove, f.exponent) : null;

  if (type === "EXTERNAL_CARRIER" && base == null) {
    return { error: "Set a price for this method. Enter 0 if delivery is free." };
  }
  if (!unpriced && type !== "EXTERNAL_CARRIER" && base == null) {
    return { error: `Set a base price${f.currency ? ` in ${f.currency}` : ""}.` };
  }
  if (type === "WEIGHT_BASED" && perKg == null) return { error: `Set a per-kg rate in ${f.currency}.` };
  if (type === "FREE_ABOVE_THRESHOLD" && freeAbove == null) {
    return { error: `Set the free-shipping threshold in ${f.currency}.` };
  }
  // A free external-carrier method (rate 0) needs no currency; every other priced method does.
  const needsCurrency = !unpriced && !(type === "EXTERNAL_CARRIER" && base === 0);
  if (needsCurrency && !f.currency) {
    return { error: "Your shop's market currency hasn't loaded yet. Try again." };
  }
  return {
    input: {
      name: f.name.trim(),
      methodType: type,
      currencyCode: needsCurrency || (type === "EXTERNAL_CARRIER" && f.currency) ? f.currency : null,
      rules: {
        baseRateMinor: base,
        perKgRateMinor: perKg,
        freeAboveMinor: freeAbove,
        maxWeightGrams: intOf(f.maxWeight),
        transitMinDays: intOf(f.transitMin),
        transitMaxDays: intOf(f.transitMax),
      },
    },
  };
}
