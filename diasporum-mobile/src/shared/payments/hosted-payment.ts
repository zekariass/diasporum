/**
 * Provider-hosted payment pages (ArifPay) shown in a WebView. The WebView closes when the
 * provider sends the customer back to one of our return pages; the app then asks the backend,
 * which asks the provider. The return URL and its `result` parameter are only a cue to ask —
 * they never decide whether a payment succeeded.
 */

/** Return pages served by the backend (they settle nothing; they only end the WebView). */
export const RETURN_PATHS = [
  "/api/v1/billing/checkout/return",
  "/api/v1/webhooks/ticket-payments/arifpay/return",
  "/api/v1/shop/checkout/return",
] as const;

/** Whether the WebView reached our return page (by the prefix the backend sent, or by path). */
export function isPaymentReturnUrl(url: string, returnUrlPrefix?: string | null): boolean {
  if (returnUrlPrefix && url.startsWith(returnUrlPrefix)) return true;
  try {
    const path = new URL(url).pathname;
    return RETURN_PATHS.some((p) => path.endsWith(p));
  } catch {
    return false;
  }
}

/** What the provider told the customer on the way back: a hint for wording only. */
export function paymentReturnHint(url: string): "success" | "cancelled" | "error" {
  try {
    const result = new URL(url).searchParams.get("result")?.toLowerCase();
    return result === "cancelled" || result === "error" ? result : "success";
  } catch {
    return "success";
  }
}

/**
 * Wallet and banking apps (telebirr, CBE Birr…) are opened through their own URL schemes;
 * those must leave the WebView and go to the OS.
 */
export function opensOutsidePaymentWebView(url: string): boolean {
  const scheme = url.split(":", 1)[0]?.toLowerCase() ?? "";
  return !["https", "http", "about", "data", "blob"].includes(scheme);
}

/** Only https pages are opened. */
export function safePaymentUrl(url: string | null | undefined): string | null {
  return typeof url === "string" && url.startsWith("https://") ? url : null;
}
