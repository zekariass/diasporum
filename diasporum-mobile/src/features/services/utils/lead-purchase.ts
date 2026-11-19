/**
 * Presentation helpers for lead purchasing. Everything here derives from the
 * server's LeadQuote / LeadAccess — prices, eligibility and balances are
 * never computed on the client.
 */
import { ApiError } from "@/core/api/api-error";
import type {
  ContactAddress,
  LeadQuote,
} from "../types/service-marketplace-types";

export type LeadPurchaseState =
  | "purchased"
  | "revoked"
  | "free"
  | "paid"
  | "insufficient"
  | "unavailable";

export function leadPurchaseState(quote: LeadQuote): LeadPurchaseState {
  if (quote.purchased) return "purchased";
  if (quote.reason === "LEAD_ACCESS_REVOKED") return "revoked";
  if (quote.reason === "INSUFFICIENT_LEAD_CREDITS") return "insufficient";
  if (!quote.canPurchase) return "unavailable";
  return quote.free ? "free" : "paid";
}

/** "€12.50" — or "Free" for a zero price. */
export function formatLeadPrice(amount: number, currency: string): string {
  if (!amount) return "Free";
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** The provider's remaining lead balance as the server reported it, or null. */
export function creditBalanceLabel(quote: LeadQuote): string | null {
  if (quote.free || quote.purchased) return null;
  if (quote.creditSource === "CREDIT_GRANT") {
    return quote.availableCredits == null
      ? "Unlimited lead credits"
      : `${plural(quote.availableCredits, "lead credit", "lead credits")} available`;
  }
  if (quote.creditSource === "PLAN_ENTITLEMENT") {
    return quote.remainingIncludedLeads == null
      ? "Unlimited leads on your plan"
      : `${plural(quote.remainingIncludedLeads, "lead", "leads")} left on your plan`;
  }
  return null;
}

/** Balance after one purchase, when the server reported a finite balance. */
export function balanceAfterPurchase(quote: LeadQuote): string | null {
  if (quote.creditSource === "CREDIT_GRANT" && quote.availableCredits != null) {
    return plural(
      Math.max(0, quote.availableCredits - 1),
      "lead credit",
      "lead credits",
    );
  }
  if (
    quote.creditSource === "PLAN_ENTITLEMENT" &&
    quote.remainingIncludedLeads != null
  ) {
    return `${plural(Math.max(0, quote.remainingIncludedLeads - 1), "lead", "leads")} on your plan`;
  }
  return null;
}

const REASON_COPY: Record<string, string> = {
  ALREADY_PURCHASED: "You already unlocked this lead.",
  LEAD_ACCESS_REVOKED:
    "Your access to this lead was revoked by moderation. Contact support if you think this is a mistake.",
  INSUFFICIENT_LEAD_CREDITS:
    "You don't have any lead credits left. Add credits to unlock this customer's contact details.",
  REQUEST_NOT_OPEN:
    "This job is no longer accepting providers, so it can't be unlocked.",
  PROVIDER_ONBOARDING_NOT_APPROVED:
    "Your provider profile must be approved before you can unlock leads.",
  PROVIDER_NOT_ACTIVE:
    "Your provider profile is paused or closed. Resume it to unlock leads.",
  PROVIDER_CATEGORY_MISMATCH:
    "This job is outside the service categories on your provider profile.",
  PROVIDER_OUT_OF_SERVICE_AREA:
    "This job is outside your service area. Widen your service radius to unlock it.",
  SERVICE_PROVIDER_CAPACITY_REACHED:
    "This job already has the maximum number of providers.",
  CUSTOMER_CANNOT_PURCHASE_OWN_LEAD: "You can't unlock your own request.",
};

export function leadReasonMessage(reason: string): string {
  return REASON_COPY[reason] ?? "This lead can't be unlocked right now.";
}

/** Maps a failed purchase to user copy, flagging the insufficient-credit case. */
export function leadPurchaseError(cause: unknown): {
  message: string;
  insufficientCredits: boolean;
} {
  if (ApiError.isApiError(cause)) {
    const code = cause.backendCode;
    if (code === "INSUFFICIENT_LEAD_CREDITS") {
      return {
        message: REASON_COPY.INSUFFICIENT_LEAD_CREDITS,
        insufficientCredits: true,
      };
    }
    if (code && REASON_COPY[code]) {
      return { message: REASON_COPY[code], insufficientCredits: false };
    }
    if (cause.isNetworkError) {
      return {
        message:
          "We couldn't reach the server. You were not charged — check your connection and try again.",
        insufficientCredits: false,
      };
    }
    return { message: cause.userMessage, insufficientCredits: false };
  }
  return {
    message: "The lead could not be unlocked. You were not charged.",
    insufficientCredits: false,
  };
}

export function formatContactAddress(address: ContactAddress): string {
  return (
    address.formattedAddress ??
    [
      address.addressLine1,
      address.addressLine2,
      address.city,
      address.region,
      address.postalCode,
    ]
      .filter(Boolean)
      .join(", ")
  );
}
