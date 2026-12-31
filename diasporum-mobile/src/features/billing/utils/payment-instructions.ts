/**
 * Bank-transfer instructions for a Premium payment: the account, amount and payment reference
 * the server returned when checkout started. No endpoint returns them again, and any route can be
 * opened by a link, so they go to the instructions screen in memory and the route carries only the
 * payment id. Without them the screen says the details are unavailable and still takes a proof.
 */
import { handOffServerData, useHandedOffServerData } from "@/shared/payments/payment-page-handoff";
import type { CheckoutResult } from "../types/billing-types";

/** Leaves a checkout result's instructions for the instructions screen and returns its route. */
export function handOffPaymentInstructions(
  result: CheckoutResult,
): { pathname: "/(app)/billing/payment/[paymentId]"; params: { paymentId: string } } {
  handOffServerData("billingTransfer", result.paymentId, result);
  return { pathname: "/(app)/billing/payment/[paymentId]", params: { paymentId: result.paymentId } };
}

/** The checkout result handed off for `paymentId` when the screen opened, if any. */
export function useHandedOffInstructions(paymentId: string | undefined): CheckoutResult | null {
  return useHandedOffServerData<CheckoutResult>("billingTransfer", paymentId);
}
