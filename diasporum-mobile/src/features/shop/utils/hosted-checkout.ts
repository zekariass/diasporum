/**
 * How a shop order's payment page is opened. Stripe pages open in the system auth session
 * (openOrderPayment). ArifPay's page is shown inside the app (a WebView, like ticket and
 * subscription payments), so wallet apps such as telebirr can be handed off and the page closes
 * as soon as ArifPay sends the buyer back to our return page.
 */

/** Providers whose hosted page is shown in the in-app payment screen. */
const IN_APP_PAGE_PROVIDERS = new Set(["ARIFPAY"]);

export function opensInAppPaymentPage(provider: string | null | undefined): boolean {
  return !!provider && IN_APP_PAGE_PROVIDERS.has(provider.toUpperCase());
}

/** Route of the in-app payment screen for an order's hosted page. */
export function shopPaymentRoute(orderId: string, paymentUrl: string, returnUrlPrefix?: string | null): string {
  const query = [`url=${encodeURIComponent(paymentUrl)}`];
  if (returnUrlPrefix) query.push(`returnUrlPrefix=${encodeURIComponent(returnUrlPrefix)}`);
  return `/(app)/shop/pay/${encodeURIComponent(orderId)}?${query.join("&")}`;
}

/** What the buyer is told after the payment page closed, from the order as the server reports it. */
export type ShopPaymentOutcome = "paid" | "processing" | "notCompleted" | "closed";

export function shopPaymentOutcome(
  order: { status: string; paymentStatus: string | null },
  hint: "success" | "cancelled" | "error",
): ShopPaymentOutcome {
  if (order.status !== "PAYMENT_PENDING") {
    return order.status === "PAYMENT_FAILED" || order.status === "CANCELLED" ? "closed" : "paid";
  }
  return hint === "success" ? "processing" : "notCompleted";
}
