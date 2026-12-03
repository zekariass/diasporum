/**
 * Add-to-calendar for events — expo-calendar (next-gen API, SDK 58).
 * The event's own IANA timezone travels with the calendar entry so wall-clock
 * times stay correct regardless of the device timezone. Write-only permission
 * is sufficient (no calendar read access is requested on iOS).
 *
 * The module is required lazily: it contains native code, so dev-client
 * binaries built before the dependency was added (or Expo Go) lack it —
 * the caller degrades to "unavailable" instead of crashing the screen.
 */

import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type CalendarResult = "added" | "denied" | "unavailable" | "duplicate";

type CalendarModule = typeof import("expo-calendar");

/**
 * eventId → native calendar entry id for events this device added. Persisted
 * so repeat taps do not create duplicate calendar events. Write-only iOS
 * permission cannot read the calendar back to verify — the map is the source
 * of truth for "we added it here".
 */
const ENTRIES_KEY = "diasporum.calendarEvents.v1";

async function readEntries(): Promise<Record<string, string>> {
  try {
    const raw = await AsyncStorage.getItem(ENTRIES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export async function hasCalendarEntry(eventId: string): Promise<boolean> {
  return (await readEntries())[eventId] != null;
}

async function markCalendarEntry(
  eventId: string,
  calendarEventId: string,
): Promise<void> {
  try {
    const entries = await readEntries();
    entries[eventId] = calendarEventId;
    await AsyncStorage.setItem(ENTRIES_KEY, JSON.stringify(entries));
  } catch {
    // Best-effort — a missed write only means the duplicate guard is weaker.
  }
}

async function writableCalendar(
  Calendar: CalendarModule,
): Promise<InstanceType<CalendarModule["ExpoCalendar"]> | null> {
  if (Platform.OS === "ios") {
    try {
      return Calendar.getDefaultCalendarSync();
    } catch {
      return null;
    }
  }
  const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  return (
    calendars.find((c) => c.isPrimary && c.allowsModifications) ??
    calendars.find((c) => c.allowsModifications) ??
    null
  );
}

export async function addEventToCalendar(input: {
  /** Event id — used to remember that this event was already added. */
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  location: string | null;
  url: string | null;
  description: string;
  /** Skip the duplicate check (e.g. user deleted the calendar entry). */
  force?: boolean;
}): Promise<CalendarResult> {
  try {
    if (!input.force && (await hasCalendarEntry(input.id)))
      return "duplicate";
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: optional native module
    const Calendar = require("expo-calendar") as CalendarModule;
    const permission = await Calendar.requestCalendarPermissions(true);
    if (!permission.granted) return "denied";
    const calendar = await writableCalendar(Calendar);
    if (!calendar) return "unavailable";
    const created = await calendar.createEvent({
      title: input.title,
      startDate: new Date(input.startsAt),
      endDate: input.endsAt
        ? new Date(input.endsAt)
        : new Date(new Date(input.startsAt).getTime() + 60 * 60 * 1000),
      timeZone: input.timezone,
      location: input.location ?? undefined,
      url: input.url ?? undefined,
      notes: input.description,
    });
    await markCalendarEntry(input.id, created.id ?? "");
    return "added";
  } catch {
    return "unavailable";
  }
}
