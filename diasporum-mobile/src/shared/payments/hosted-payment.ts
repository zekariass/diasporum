/**
 * Provider-hosted payment pages (ArifPay) shown in a WebView. The WebView closes when the
 * provider sends the customer back to one of our return pages; the app then asks the backend,
 * which asks the provider. The return URL and its `result` parameter are only a cue to ask —
 * they never decide whether a payment succeeded.
 *
 * The page a payment screen opens always comes from the server (see payment-page-handoff), never
 * from the route: every route can be opened by a link.
 */
import { Linking } from "react-native";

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

/** Blank frames (about:blank): nothing is fetched, so they may load in the page. */
const IN_PAGE_SCHEMES = new Set(["about"]);
/**
 * Never loaded in the page and never handed to the OS: plain http (anyone on the way can read or
 * change it), inline documents, local files and scripts.
 */
const REFUSED_SCHEMES = new Set(["http", "data", "blob", "file", "javascript"]);

export type PaymentNavigation = "return" | "load" | "external" | "refuse";

/**
 * What the in-app payment page does with a navigation: our return page ends it; https pages load
 * whatever their host (providers and banks' 3-D Secure pages redirect across hosts); wallet and
 * banking apps (telebirr, CBE Birr…), opened through their own URL schemes, go to the OS; anything
 * else, plain http included, is refused.
 */
export function paymentNavigation(url: string, returnUrlPrefix?: string | null): PaymentNavigation {
  if (isPaymentReturnUrl(url, returnUrlPrefix)) return "return";
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase();
  if (scheme === "https" || (scheme && IN_PAGE_SCHEMES.has(scheme))) return "load";
  if (!scheme || REFUSED_SCHEMES.has(scheme)) return "refuse";
  return "external";
}

/** Wallet and banking apps must leave the WebView and go to the OS. */
export function opensOutsidePaymentWebView(url: string): boolean {
  return paymentNavigation(url) === "external";
}

/**
 * The payment page's onShouldStartLoadWithRequest: true only for pages that load in it. Our return
 * page calls `onReturn` with the provider's hint, and wallet apps are opened outside.
 */
export function allowPaymentNavigation(
  url: string,
  returnUrlPrefix: string | null | undefined,
  onReturn: (hint: "success" | "cancelled" | "error") => void,
): boolean {
  switch (paymentNavigation(url, returnUrlPrefix)) {
    case "return":
      onReturn(paymentReturnHint(url));
      return false;
    case "external":
      Linking.openURL(url).catch(() => undefined);
      return false;
    case "load":
      return true;
    default:
      return false;
  }
}

/**
 * The payment page's originWhitelist: https only (react-native-webview hands addresses outside it
 * to the OS without loading them, which is how wallet apps open). A plain-http return page the
 * server named (local development) is let through only so that the page can close on it;
 * allowPaymentNavigation still refuses every other http address.
 */
export function paymentOriginWhitelist(returnUrlPrefix?: string | null): string[] {
  const returnOrigin = returnUrlPrefix?.startsWith("http://")
    ? /^http:\/\/[^/?#]+/i.exec(returnUrlPrefix)?.[0]
    : undefined;
  return returnOrigin ? ["https://*", returnOrigin] : ["https://*"];
}

/** Only https pages are opened. */
export function safePaymentUrl(url: string | null | undefined): string | null {
  return typeof url === "string" && url.startsWith("https://") ? url : null;
}

/** An order id as the server issues them: anything else never reaches an API path. */
export function isPaymentOrderId(id: string | null | undefined): id is string {
  return typeof id === "string" && /^[A-Za-z0-9-]{1,64}$/.test(id);
}
