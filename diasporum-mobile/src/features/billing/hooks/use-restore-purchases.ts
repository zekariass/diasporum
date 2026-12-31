/**
 * "Restore purchases" for App Store / Google Play subscriptions (RevenueCat).
 *
 * Restores with the store SDK, then asks the backend to check the restored
 * entitlement with RevenueCat and update the account; the app's own reading
 * is never sent. Outcomes are told with the app alert; `onRestored` runs as
 * soon as Premium is back so the screen can re-read the subscription.
 *
 * Only offered where store purchases apply: a native build with RevenueCat
 * configured, in a country whose plans are sold through the store.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { isPurchasesError, PURCHASES_ERROR_CODE } from "react-native-purchases";

import { t } from "@/core/i18n";
import { Purchases, useRevenueCat } from "@/core/revenuecat/revenuecat-provider";
import { appAlert } from "@/shared/components/alert-host";
import type { BillingOption, StoreRestoreResult } from "../types/billing-types";
import { billingErrorCode, friendlyBillingMessage } from "../utils/billing-errors";
import { STORE_PROVIDER_KEY } from "../utils/store";
import { useBillingApi } from "./use-billing-api";

const PREMIUM_ENTITLEMENT = "premium";

export interface UseRestorePurchasesOptions {
  /**
   * The caller's purchasable options when the screen already has them;
   * omitted, the hook loads them itself to see whether the store sells here.
   */
  options?: readonly BillingOption[] | null;
  /** Runs after Premium was restored (refresh the screen's Premium state). */
  onRestored?: (result: StoreRestoreResult) => void;
}

export interface RestorePurchasesState {
  /** Whether to show the action at all. */
  available: boolean;
  restoring: boolean;
  restore: () => Promise<void>;
}

export function hasStorePlans(options: readonly BillingOption[] | null | undefined): boolean {
  return (options ?? []).some((o) => o.providerKey === STORE_PROVIDER_KEY);
}

function errorMessage(e: unknown): string {
  switch (billingErrorCode(e)) {
    case "STORE_PURCHASES_UNAVAILABLE":
      return t("restorePurchases.unavailable");
    case "STORE_PURCHASE_NOT_RECOGNISED":
      return t("restorePurchases.notRecognised");
    default:
      return friendlyBillingMessage(e, t("restorePurchases.errorBody"));
  }
}

export function useRestorePurchases({
  options,
  onRestored,
}: UseRestorePurchasesOptions = {}): RestorePurchasesState {
  const api = useBillingApi();
  const { isAvailable, isConfigured } = useRevenueCat();
  const storeReady = isAvailable && isConfigured && !!Purchases;
  const given = options !== undefined;
  const [loadedStorePlans, setLoadedStorePlans] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const busy = useRef(false);
  const onRestoredRef = useRef(onRestored);
  useEffect(() => {
    onRestoredRef.current = onRestored;
  }, [onRestored]);

  useEffect(() => {
    if (given || !storeReady) return;
    let cancelled = false;
    api
      .options()
      .then((v) => {
        if (!cancelled) setLoadedStorePlans(hasStorePlans(v?.options));
      })
      .catch(() => {
        if (!cancelled) setLoadedStorePlans(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, given, storeReady]);

  const storePlans = given ? hasStorePlans(options) : loadedStorePlans;

  const restore = useCallback(async () => {
    if (!Purchases || busy.current) return;
    busy.current = true;
    setRestoring(true);
    try {
      const info = await Purchases.restorePurchases();
      if (!info?.entitlements?.active?.[PREMIUM_ENTITLEMENT]) {
        appAlert(t("restorePurchases.nothingTitle"), t("restorePurchases.nothingBody"));
        return;
      }
      const result = await api.restoreStorePurchases();
      if (result?.status === "RESTORED") {
        onRestoredRef.current?.(result);
        appAlert(t("restorePurchases.successTitle"), t("restorePurchases.successBody"));
      } else if (result?.status === "NOTHING_TO_RESTORE") {
        appAlert(t("restorePurchases.nothingTitle"), t("restorePurchases.nothingBody"));
      } else {
        appAlert(t("restorePurchases.pendingTitle"), t("restorePurchases.pendingBody"));
      }
    } catch (e) {
      if (isPurchasesError(e) && e.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) {
        return;
      }
      appAlert(t("restorePurchases.errorTitle"), errorMessage(e));
    } finally {
      busy.current = false;
      setRestoring(false);
    }
  }, [api]);

  return { available: storeReady && storePlans, restoring, restore };
}
