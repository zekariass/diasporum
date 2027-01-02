/**
 * Hook for purchasing subscriptions through RevenueCat.
 * Returns available offerings and a purchase function.
 * On web or when RevenueCat is not configured, returns empty state.
 */

import { useCallback, useEffect, useState } from "react";
import {
  Purchases,
  useRevenueCat,
} from "@/core/revenuecat/revenuecat-provider";
import type {
  PurchasesOffering,
  PurchasesPackage,
} from "react-native-purchases";
import { isPurchasesError, PURCHASES_ERROR_CODE } from "react-native-purchases";

export interface RevenueCatState {
  available: boolean;
  loading: boolean;
  offerings: PurchasesOffering | null;
  packages: PurchasesPackage[];
  purchase: (pkg: PurchasesPackage) => Promise<boolean>;
  error: string | null;
}

export function useRevenueCatPurchase(): RevenueCatState {
  const { isAvailable, isConfigured } = useRevenueCat();
  const [settled, setSettled] = useState(false);
  const [offerings, setOfferings] =
    useState<PurchasesOffering | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAvailable || !isConfigured || !Purchases) return;
    let cancelled = false;
    Purchases.getOfferings()
      .then((result) => {
        if (cancelled) return;
        setOfferings(result.current);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Failed to load offerings");
      })
      .finally(() => {
        if (!cancelled) setSettled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isAvailable, isConfigured]);

  const purchase = useCallback(
    async (pkg: PurchasesPackage): Promise<boolean> => {
      if (!Purchases) return false;
      setError(null);
      try {
        const result = await Purchases.purchasePackage(pkg);
        return !!result.customerInfo.entitlements.active["premium"];
      } catch (e: unknown) {
        if (
          isPurchasesError(e) &&
          e.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR
        ) {
          return false;
        }
        setError(
          e instanceof Error ? e.message : "Purchase failed. Please try again.",
        );
        return false;
      }
    },
    [],
  );

  return {
    available: isAvailable && isConfigured,
    loading: isAvailable && isConfigured && !settled,
    offerings,
    packages: offerings?.availablePackages ?? [],
    purchase,
    error,
  };
}
