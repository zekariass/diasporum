/**
 * Device location for nearby discovery and branch map pins (expo-location),
 * plus the keyboard used for manual coordinate entry.
 */
import { Platform, type KeyboardTypeOptions } from "react-native";
import * as Location from "expo-location";

export type DeviceLocationResult =
  | { ok: true; latitude: number; longitude: number }
  | { ok: false; reason: "denied" | "unavailable" };

/**
 * iOS `decimal-pad` has no minus key, so southern latitudes and western
 * longitudes could not be typed; `numbers-and-punctuation` has one. Android's
 * `numeric` keyboard is signed and decimal.
 */
export const COORDINATE_KEYBOARD: KeyboardTypeOptions =
  Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric";

/** Keyboard for HH:MM time entry (needs a colon on iOS). */
export const TIME_KEYBOARD: KeyboardTypeOptions =
  Platform.OS === "ios" ? "numbers-and-punctuation" : "default";

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Asks for foreground permission, then reads one balanced-accuracy fix. */
export async function getDeviceLocation(digits = 5): Promise<DeviceLocationResult> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return { ok: false, reason: "denied" };
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      ok: true,
      latitude: round(position.coords.latitude, digits),
      longitude: round(position.coords.longitude, digits),
    };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/**
 * Ambient fix for distance labels: never prompts. Uses the OS-cached position
 * when permission is already granted; otherwise returns without a fix, so the
 * system dialog only appears after the member asks for something location-based
 * (Near me, sort by distance) and the reason is obvious.
 */
export async function getDeviceLocationQuietly(digits = 5): Promise<DeviceLocationResult> {
  try {
    const status = await Location.getForegroundPermissionsAsync();
    if (status.status === "denied") return { ok: false, reason: "denied" };
    if (!status.granted) return { ok: false, reason: "unavailable" };
    const cached = await Location.getLastKnownPositionAsync();
    const position =
      cached ??
      (await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }));
    if (!position) return { ok: false, reason: "unavailable" };
    return {
      ok: true,
      latitude: round(position.coords.latitude, digits),
      longitude: round(position.coords.longitude, digits),
    };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

export function locationFailureMessage(reason: "denied" | "unavailable"): string {
  return reason === "denied"
    ? "Location access is off. Turn it on in Settings, or enter coordinates yourself."
    : "We couldn't get your location right now. Try again, or enter coordinates yourself.";
}
