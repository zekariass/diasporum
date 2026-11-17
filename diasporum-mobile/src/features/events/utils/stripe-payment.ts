/**
 * Stripe PaymentSheet for ticket orders. The backend creates the
 * PaymentIntent on the platform account and returns its `clientSecret`; the
 * sheet confirms it on-device (cards + 3DS/SCA). This module never marks an
 * order paid — callers must re-fetch the order until the server says PAID
 * (the payment webhook settles it).
 *
 * `@stripe/stripe-react-native` (0.81.0, the SDK 58 pin) is included in Expo
 * Go for card payments; Google Pay / Apple Pay would need a development build
 * (not enabled here). It is still required lazily so a dev client built
 * before the dependency was added degrades to "unavailable" instead of
 * crashing (same approach as event-calendar.ts).
 */

import Constants from "expo-constants";
import * as Linking from "expo-linking";

import { appConfig } from "@/core/config/env";

type StripeModule = typeof import("@stripe/stripe-react-native");

export type StripeAvailability = "ready" | "no-key" | "no-native-module";

export type PaymentSheetOutcome =
  | { kind: "succeeded" }
  | { kind: "canceled" }
  | { kind: "failed"; message: string };

/**
 * Return URL scheme for redirect-based authentication (3DS). Expo Go needs
 * the exp:// "--" form; standalone/dev builds use the app scheme. Pattern
 * from the Expo SDK 58 Stripe guide.
 */
function urlScheme(): string {
  return Constants.appOwnership === "expo"
    ? Linking.createURL("/--/")
    : Linking.createURL("");
}

let cached: StripeModule | null | undefined;
let initializedKey: string | null = null;

function loadStripe(): StripeModule | null {
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: optional native module
    cached = require("@stripe/stripe-react-native") as StripeModule;
  } catch {
    cached = null;
  }
  return cached;
}

export function stripeAvailability(): StripeAvailability {
  if (!appConfig.stripePublishableKey) return "no-key";
  return loadStripe() ? "ready" : "no-native-module";
}

export async function payWithPaymentSheet(clientSecret: string): Promise<PaymentSheetOutcome> {
  const stripe = loadStripe();
  const key = appConfig.stripePublishableKey;
  if (!stripe || !key) {
    return { kind: "failed", message: "Card payments aren't available in this build." };
  }
  try {
    if (initializedKey !== key) {
      await stripe.initStripe({ publishableKey: key, urlScheme: urlScheme() });
      initializedKey = key;
    }
    const init = await stripe.initPaymentSheet({
      paymentIntentClientSecret: clientSecret,
      merchantDisplayName: "Diasporum",
      returnURL: Linking.createURL("stripe-redirect"),
    });
    if (init.error) {
      return { kind: "failed", message: init.error.localizedMessage ?? init.error.message };
    }
    const result = await stripe.presentPaymentSheet();
    if (!result.error) return { kind: "succeeded" };
    if (result.error.code === stripe.PaymentSheetError.Canceled) return { kind: "canceled" };
    return { kind: "failed", message: result.error.localizedMessage ?? result.error.message };
  } catch {
    return { kind: "failed", message: "The payment sheet couldn't be opened. Please try again." };
  }
}
