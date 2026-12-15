/**
 * Links an event can open: the venue in the phone's map app and the online
 * event page. Pure helpers so they can be tested without native modules.
 */

import { Platform } from "react-native";

/** Only plain web links are opened from an event (never javascript:, file: ...). */
export function safeWebUrl(url: string | null | undefined): string | null {
  const value = url?.trim();
  if (!value) return null;
  return /^https?:\/\/[^\s]+$/i.test(value) ? value : null;
}

/** Search link for a venue name; opens in the default map app. */
export function mapsUrl(place: string, os: string = Platform.OS): string {
  const q = encodeURIComponent(place.trim());
  if (os === "ios") return `https://maps.apple.com/?q=${q}`;
  if (os === "android") return `geo:0,0?q=${q}`;
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}

/** Browser version of the map search, used when no map app handles the first link. */
export function mapsWebUrl(place: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.trim())}`;
}

/** "example.com/tickets" — a link shown without its scheme and trailing slash. */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}
