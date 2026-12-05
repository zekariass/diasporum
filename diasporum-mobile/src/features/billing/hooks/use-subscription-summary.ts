/**
 * The member's subscription in a few words, for Profile and Settings. Re-read
 * whenever the screen regains focus; null while unknown, so nothing claims
 * "free" or "premium" before the server has said so.
 */
import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";

import { summariseSubscription, type SubscriptionSummary } from "../utils/subscription-summary";
import { useBillingApi } from "./use-billing-api";

export function useSubscriptionSummary(): SubscriptionSummary | null {
  const api = useBillingApi();
  const [summary, setSummary] = useState<SubscriptionSummary | null>(null);

  useFocusEffect(
    useCallback(() => {
      api
        .current()
        .then((r) => setSummary(summariseSubscription(r?.subscription ?? null, r?.price ?? null)))
        .catch(() => {});
    }, [api]),
  );

  return summary;
}
