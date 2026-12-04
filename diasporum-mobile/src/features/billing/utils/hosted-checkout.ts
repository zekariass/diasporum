/**
 * Provider-hosted subscription checkout (ArifPay): the provider's page runs in a WebView,
 * the WebView closes when the provider sends the customer back to our return page, and the
 * app then asks the backend to confirm the payment with the provider. The return URL and its
 * `result` parameter are only a cue to ask; they never decide whether the payment succeeded.
 */
import type { BillingOption, CheckoutResult, PaymentState } from "../types/billing-types";

/** Providers whose subscription checkout is a hosted page (not an app-store purchase). */
export const HOSTED_CHECKOUT_PROVIDERS = ["ARIFPAY"] as const;

/** Path of the backend's hosted-checkout return page (GET /api/v1/billing/checkout/return). */
export const RETURN_PATH = "/api/v1/billing/checkout/return";

/**
 * App-store rules restrict selling digital subscriptions outside in-app purchase. This switch
 * lets a build hide hosted checkout per platform without a backend change:
 * EXPO_PUBLIC_EXTERNAL_SUBSCRIPTION_CHECKOUT_PLATFORMS="android,ios" (default), "android", or "".
 */
export function externalCheckoutPlatforms(
  raw: string | undefined = process.env.EXPO_PUBLIC_EXTERNAL_SUBSCRIPTION_CHECKOUT_PLATFORMS,
): string[] {
  if (raw === undefined) return ["android", "ios"];
  return raw
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
}

export function isHostedCheckoutProvider(providerKey: string): boolean {
  return (HOSTED_CHECKOUT_PROVIDERS as readonly string[]).includes(providerKey);
}

/** Drops hosted-checkout options on platforms where this build may not offer them. */
export function visibleOptions(
  options: BillingOption[],
  platform: string,
  allowed: string[] = externalCheckoutPlatforms(),
): BillingOption[] {
  if (allowed.includes(platform)) return options;
  return options.filter((o) => !isHostedCheckoutProvider(o.providerKey));
}

/** The hosted page to open for a checkout result, when the provider asked for one. */
export function hostedCheckoutUrl(result: CheckoutResult): string | null {
  if (result.status !== "REQUIRES_ACTION") return null;
  const url = result.details?.paymentUrl;
  return typeof url === "string" && url.startsWith("https://") ? url : null;
}

export function isReturnUrl(url: string, returnUrlPrefix?: string | null): boolean {
  if (returnUrlPrefix && url.startsWith(returnUrlPrefix)) return true;
  try {
    return new URL(url).pathname.endsWith(RETURN_PATH);
  } catch {
    return false;
  }
}

/** What the provider told the customer on the way back: a hint for wording only. */
export function returnHint(url: string): "success" | "cancelled" | "error" {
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
export function opensOutsideWebView(url: string): boolean {
  const scheme = url.split(":", 1)[0]?.toLowerCase() ?? "";
  return scheme !== "https" && scheme !== "http" && scheme !== "about" && scheme !== "data"
    && scheme !== "blob";
}

/**
 * Asks the backend to confirm until the payment is final or the attempts run out. ArifPay can
 * take a few seconds to mark a session paid after redirecting.
 */
export async function pollPaymentState(
  confirm: () => Promise<PaymentState>,
  opts: { attempts?: number; delayMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<PaymentState> {
  const attempts = opts.attempts ?? 5;
  const delayMs = opts.delayMs ?? 2000;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let state = await confirm();
  for (let i = 1; i < attempts && state.status === "PENDING"; i++) {
    await sleep(delayMs);
    state = await confirm();
  }
  return state;
}
