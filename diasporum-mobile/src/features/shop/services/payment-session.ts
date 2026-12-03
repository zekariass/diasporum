/**
 * Hosted-payment hand-off. The provider page redirects to a backend HTTPS
 * landing page (GET /api/v1/shop/checkout/return) which immediately opens
 * `diasporummobile://shop/orders/<id>?payment=success|cancelled` (meta refresh + link).
 * openAuthSessionAsync closes the in-app browser when that deep link is hit.
 */
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";

export function orderReturnUrl(orderId: string): string {
  return Linking.createURL(`shop/orders/${orderId}`);
}

/**
 * Opens the payment page in an auth session and resolves once it closes
 * (redirect, cancel or dismiss). Returns the `payment` query value when the
 * redirect carried one.
 */
export async function openOrderPayment(
  paymentUrl: string,
  orderId: string,
): Promise<"success" | "cancelled" | null> {
  const result = await WebBrowser.openAuthSessionAsync(paymentUrl, orderReturnUrl(orderId));
  if (result.type !== "success") return null;
  const payment = Linking.parse(result.url).queryParams?.payment;
  return payment === "success" || payment === "cancelled" ? payment : null;
}
