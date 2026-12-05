/** Delivery wording from the listed prices the server sends before checkout. */
import { formatMoney } from "../components/shop-ui";
import type { Cart, Money, ShippingSummary } from "../types/shop-types";

export function priceWord(price: Money | null | undefined): string {
  if (!price) return "Priced at checkout";
  return price.amountMinor === 0 ? "Free" : formatMoney(price);
}

/** One line for the product page: the cheapest listed method to this market. */
export function deliveryLine(shipping: ShippingSummary): string {
  const reaching = shipping.methods.filter((m) => m.shipsToMarket);
  if (shipping.methods.length === 0) return "Priced at checkout";
  if (reaching.length === 0) return "Doesn’t ship to your country";
  const priced = reaching.filter((m) => m.price);
  if (priced.length === 0) return `${reaching[0].name} · priced at checkout`;
  const best = priced.reduce((a, b) => (b.price!.amountMinor < a.price!.amountMinor ? b : a));
  return `${best.name} · ${priceWord(best.price)}`;
}

export function dispatchLine(shipping: ShippingSummary): string | null {
  const { handlingMinDays: min, handlingMaxDays: max } = shipping;
  if (min == null || max == null) return null;
  const days = min === max ? `${max}` : `${min}–${max}`;
  const from = shipping.originTown ? ` from ${shipping.originTown}` : "";
  return `Dispatches${from} in ${days} ${max === 1 ? "day" : "days"}`;
}

/** Cheapest listed delivery across every shop in the cart; null as soon as one
 *  shop has no fixed price, so a partial sum is never shown as the delivery. */
export function cartDelivery(cart: Cart): Money | null {
  let total = 0;
  for (const group of cart.groups) {
    if (!group.deliveryFrom) return null;
    total += group.deliveryFrom.amountMinor;
  }
  return cart.groups.length
    ? { ...cart.subtotal, amountMinor: total }
    : null;
}
