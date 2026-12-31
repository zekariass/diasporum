import { Platform } from "react-native";

/** The backend's name for App Store and Google Play purchases (made through RevenueCat). */
export const STORE_PROVIDER_KEY = "REVENUECAT";

export function storeName(platform: string = Platform.OS): string {
  return platform === "ios" ? "App Store" : "Google Play";
}

/** How a payment provider is called in front of members. */
export function providerLabel(providerKey: string, displayName: string): string {
  return providerKey === STORE_PROVIDER_KEY ? storeName() : displayName;
}
