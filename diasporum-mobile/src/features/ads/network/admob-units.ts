/**
 * The AdMob native ad unit Google ads in the feed load from.
 *
 * Set per platform with EXPO_PUBLIC_ADMOB_NATIVE_UNIT_IOS / _ANDROID (ad unit
 * ids are public, not secrets). Development builds fall back to Google's
 * sample native unit, which only serves test ads. A release build without a
 * unit id shows no Google ads at all, whatever the server says.
 */
import { Platform } from "react-native";

/** Google's sample "Native Advanced" units: always fill, never pay. */
export const TEST_NATIVE_UNITS = {
  ios: "ca-app-pub-3940256099942544/3986624511",
  android: "ca-app-pub-3940256099942544/2247696110",
} as const;

const UNIT_ID = /^ca-app-pub-\d{16}\/\d{10}$/;

interface UnitOptions {
  os?: string;
  dev?: boolean;
  ios?: string | undefined;
  android?: string | undefined;
}

export function nativeAdUnitId({
  os = Platform.OS,
  dev = __DEV__,
  // Static lookups: Metro only inlines EXPO_PUBLIC_* written out in full.
  ios = process.env.EXPO_PUBLIC_ADMOB_NATIVE_UNIT_IOS,
  android = process.env.EXPO_PUBLIC_ADMOB_NATIVE_UNIT_ANDROID,
}: UnitOptions = {}): string | null {
  if (os !== "ios" && os !== "android") return null;
  const configured = (os === "ios" ? ios : android)?.trim();
  if (configured && UNIT_ID.test(configured)) return configured;
  return dev ? TEST_NATIVE_UNITS[os] : null;
}
