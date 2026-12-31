/** One-time products from the App Store or Google Play, with the store's own price. */
import { useCallback, useEffect, useState } from "react";
import type { PurchasesStoreProduct } from "react-native-purchases";
import { PRODUCT_CATEGORY, PURCHASES_ERROR_CODE, isPurchasesError } from "react-native-purchases";

import { Purchases, useRevenueCat } from "@/core/revenuecat/revenuecat-provider";

export interface StoreProducts {
  loading: boolean;
  /** By product id; a product the store does not sell is missing. */
  products: Record<string, PurchasesStoreProduct>;
  /** False when the member closed the store sheet; throws when the purchase failed. */
  purchase: (product: PurchasesStoreProduct) => Promise<boolean>;
}

export function useStoreProducts(productIds: string[]): StoreProducts {
  const { isAvailable, isConfigured } = useRevenueCat();
  const usable = isAvailable && isConfigured && !!Purchases;
  const key = productIds.join("|");
  const [loaded, setLoaded] = useState<{ key: string; products: StoreProducts["products"] } | null>(null);

  useEffect(() => {
    if (!usable || !key) return;
    let cancelled = false;
    Purchases!
      .getProducts(key.split("|"), PRODUCT_CATEGORY.NON_SUBSCRIPTION)
      .then((list) => Object.fromEntries(list.map((p) => [p.identifier, p])))
      .catch(() => ({}))
      .then((products) => {
        if (!cancelled) setLoaded({ key, products });
      });
    return () => {
      cancelled = true;
    };
  }, [usable, key]);

  const purchase = useCallback(async (product: PurchasesStoreProduct) => {
    if (!Purchases) return false;
    try {
      await Purchases.purchaseStoreProduct(product);
      return true;
    } catch (e) {
      if (isPurchasesError(e) && e.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return false;
      throw e;
    }
  }, []);

  const ready = loaded?.key === key;
  return { loading: usable && !!key && !ready, products: ready && usable ? loaded.products : {}, purchase };
}
