/**
 * Initializes the RevenueCat SDK with platform-specific API keys.
 * Wraps the app to provide purchase capabilities on iOS and Android.
 * On web, RevenueCat is not available — purchases route through other providers.
 */

import React, { createContext, useContext, useEffect, useState } from "react";
import { Platform } from "react-native";

const isNative = Platform.OS === "ios" || Platform.OS === "android";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const RNPurchases = isNative ? (require("react-native-purchases").default as typeof import("react-native-purchases").default) : null;

const APPLE_API_KEY = process.env.EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY ?? "";
const GOOGLE_API_KEY = process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY ?? "";

interface RevenueCatContextValue {
  isAvailable: boolean;
  isConfigured: boolean;
}

const RevenueCatContext = createContext<RevenueCatContextValue>({
  isAvailable: false,
  isConfigured: false,
});

export function useRevenueCat(): RevenueCatContextValue {
  return useContext(RevenueCatContext);
}

export function RevenueCatProvider({
  userId,
  children,
}: {
  userId?: string;
  children: React.ReactNode;
}) {
  const [configured, setConfigured] = useState(false);

  useEffect(() => {
    if (!isNative || !RNPurchases) return;
    const apiKey = Platform.OS === "ios" ? APPLE_API_KEY : GOOGLE_API_KEY;
    if (!apiKey) return;

    RNPurchases.configure({ apiKey, appUserID: userId ?? null });
    // Children wait for this: the SDK throws when it is used before configure().
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConfigured(true);
  }, [userId]);

  useEffect(() => {
    if (!configured || !RNPurchases || !userId) return;
    RNPurchases.logIn(userId).catch(() => {});
  }, [configured, userId]);

  return (
    <RevenueCatContext.Provider
      value={{ isAvailable: isNative && !!RNPurchases, isConfigured: configured }}
    >
      {children}
    </RevenueCatContext.Provider>
  );
}

export { RNPurchases as Purchases };
