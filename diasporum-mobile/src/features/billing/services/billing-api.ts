import { Platform } from "react-native";

import type { ApiClient } from "@/core/api/api-client";
import type {
  BillingOptionsView,
  CheckoutRequest,
  CheckoutResult,
  MemberBenefits,
  PaymentState,
  PurchasedPrice,
  ProofRequest,
  ProofResult,
  StoreRestoreResult,
  SubscriptionView,
} from "../types/billing-types";
import { visibleOptions } from "../utils/hosted-checkout";

const BASE = "/api/v1/me/billing";

function blankToUndefined(v: string | null | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

export function createBillingApi(client: ApiClient) {
  return {
    /** Hosted-checkout options are dropped on platforms this build may not offer them on. */
    options: async (countryId?: string): Promise<BillingOptionsView> => {
      const view = await client.get<BillingOptionsView>(
        countryId
          ? `${BASE}/options?countryId=${encodeURIComponent(countryId)}`
          : `${BASE}/options`,
        { authenticated: true },
      );
      return view && Array.isArray(view.options)
        ? { ...view, options: visibleOptions(view.options, Platform.OS) }
        : view;
    },

    benefits: () =>
      client.get<MemberBenefits>(`${BASE}/benefits`, { authenticated: true }),

    checkout: (req: CheckoutRequest) =>
      client.post<CheckoutResult>(`${BASE}/checkout`, req, {
        authenticated: true,
      }),

    /** Backend wraps the result as `{ subscription: SubscriptionView | null }`. */
    subscription: async (): Promise<SubscriptionView | null> => {
      const res = await client.get<{ subscription: SubscriptionView | null }>(
        `${BASE}/subscription`,
        { authenticated: true },
      );
      return res?.subscription ?? null;
    },

    /** The current subscription together with what was paid for its term. */
    current: () =>
      client.get<{ subscription: SubscriptionView | null; price: PurchasedPrice | null }>(
        `${BASE}/subscription`,
        { authenticated: true },
      ),

    /** `billingArrangement` must be sent as exactly "PREPAID" for renewals. */
    renew: (req: Partial<CheckoutRequest> & { idempotencyKey: string }) =>
      client.post<CheckoutResult>(
        `${BASE}/subscription/renew`,
        { ...req, billingArrangement: "PREPAID" },
        { authenticated: true },
      ),

    /** Back from a hosted checkout: the backend confirms with the provider. */
    confirmPayment: (paymentId: string) =>
      client.post<PaymentState>(
        `${BASE}/payments/${encodeURIComponent(paymentId)}/confirm`,
        {},
        { authenticated: true },
      ),

    /**
     * After the store SDK restored: the backend asks RevenueCat about the caller and brings the
     * account in line. The app's own view of the entitlement is never sent.
     */
    restoreStorePurchases: () =>
      client.post<StoreRestoreResult>(`${BASE}/store-purchases/restore`, {}, {
        authenticated: true,
      }),

    submitProof: (paymentId: string, req: ProofRequest) =>
      client.post<ProofResult>(
        `${BASE}/payments/${encodeURIComponent(paymentId)}/proofs`,
        {
          proofReference: blankToUndefined(req.proofReference),
          mediaObjectId: blankToUndefined(req.mediaObjectId),
          notes: blankToUndefined(req.notes),
        },
        { authenticated: true },
      ),
  };
}

export type BillingApi = ReturnType<typeof createBillingApi>;
