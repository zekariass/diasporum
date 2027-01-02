import { safeTimezone } from "./paths.ts";
import { PHONE_PROBLEM, validPhone } from "./profile-input.ts";
import type { BusinessLocation, OpeningHours } from "./types.ts";

/** A place of a directory profile: its form, and how its address and opening hours read. */

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

export interface DayDraft {
  open: boolean;
  /** "09:00" */
  from: string;
  to: string;
}

export interface LocationDraft {
  name: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postalCode: string;
  /** What people see instead of the lines above; blank for those lines. */
  shownAs: string;
  /** "51.5072, -0.1276"; blank for none. */
  position: string;
  timezone: string;
  visible: boolean;
  main: boolean;
  withHours: boolean;
  /** Monday first. */
  days: DayDraft[];
}

const usualDay = (index: number): DayDraft => ({ open: index < 5, from: "09:00", to: "17:00" });
const time = (value: string | null, other: string) => value?.slice(0, 5) ?? other;

export function draftFromLocation(stored: BusinessLocation | null, timezone: string): LocationDraft {
  if (!stored) {
    return {
      name: "", phone: "", line1: "", line2: "", city: "", region: "", postalCode: "", shownAs: "", position: "", timezone,
      visible: true, main: false, withHours: true, days: WEEKDAYS.map((_, i) => usualDay(i)),
    };
  }
  const a = stored.address;
  return {
    name: stored.locationName ?? "",
    phone: stored.phone ?? "",
    line1: a.addressLine1 ?? "",
    line2: a.addressLine2 ?? "",
    city: a.city ?? "",
    region: a.region ?? "",
    postalCode: a.postalCode ?? "",
    shownAs: a.formattedAddress ?? "",
    position: a.latitude === null || a.longitude === null ? "" : `${a.latitude}, ${a.longitude}`,
    timezone: safeTimezone(stored.timezone),
    visible: stored.active,
    main: stored.primary,
    withHours: stored.hours.length > 0,
    days: WEEKDAYS.map((_, i) => {
      const day = stored.hours.find((h) => h.dayOfWeek === i + 1);
      // Once there are hours, a day without any is closed.
      if (!day) return { ...usualDay(i), ...(stored.hours.length > 0 ? { open: false } : {}) };
      return { open: !day.closed, from: time(day.openTime, "09:00"), to: time(day.closeTime, "17:00") };
    }),
  };
}

const TEXTS = ["name", "phone", "line1", "line2", "city", "region", "postalCode", "shownAs", "position", "timezone"] as const;
const FLAGS = ["visible", "main", "withHours"] as const;

/** The form as it came from the browser, or null when it isn't one. */
export function parseLocationDraft(form: unknown): LocationDraft | null {
  if (typeof form !== "object" || form === null) return null;
  const f = form as Record<string, unknown>;
  if (TEXTS.some((key) => typeof f[key] !== "string") || FLAGS.some((key) => typeof f[key] !== "boolean")) return null;
  const isDay = (d: unknown): d is DayDraft => {
    const day = d as Record<string, unknown> | null;
    return typeof day === "object" && day !== null && typeof day.open === "boolean" && typeof day.from === "string" && typeof day.to === "string";
  };
  if (!Array.isArray(f.days) || f.days.length !== 7 || !f.days.every(isDay)) return null;
  return {
    ...(Object.fromEntries([...TEXTS, ...FLAGS].map((key) => [key, f[key]])) as unknown as LocationDraft),
    days: f.days.map(({ open, from, to }) => ({ open, from, to })),
  };
}

/** "51.5072, -0.1276", as maps copy it, or null when it isn't a place on earth. */
export function parsePosition(text: string): { latitude: number; longitude: number } | null {
  const match = /^\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?$/.exec(text.trim().replace(/−/g, "-"));
  if (!match) return null;
  const [latitude, longitude] = [Number(match[1]), Number(match[2])];
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}

type Result = { ok: true; input: Record<string, unknown> } | { ok: false; error: string };

const fail = (error: string): Result => ({ ok: false, error });
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const LIMITS = [["name", 200, "name"], ["line1", 240, "street"], ["line2", 240, "second address line"], ["city", 120, "city"], ["region", 120, "region"], ["postalCode", 40, "postcode"], ["shownAs", 1000, "address"]] as const;

export function buildLocationInput(draft: LocationDraft, stored: BusinessLocation | null): Result {
  const d = Object.fromEntries(TEXTS.map((key) => [key, draft[key].trim()])) as Pick<LocationDraft, (typeof TEXTS)[number]>;
  for (const [key, max, word] of LIMITS) {
    if (d[key].length > max) return fail(`The ${word} can have up to ${max} characters.`);
  }
  if (!d.line1 && !d.city && !d.shownAs) return fail("Add a street or a city.");
  if (!validPhone(d.phone)) return fail(PHONE_PROBLEM);
  if (safeTimezone(d.timezone) !== d.timezone) return fail("Choose the timezone of this location.");
  const position = d.position ? parsePosition(d.position) : null;
  if (d.position && !position) return fail("The map position needs two numbers, such as 51.5072, -0.1276.");
  const before = draftFromLocation(stored, d.timezone).position;
  if (draft.withHours) {
    const broken = draft.days.findIndex((day) => day.open && !(TIME.test(day.from) && TIME.test(day.to)));
    if (broken >= 0) return fail(`Say when you open and close on ${WEEKDAYS[broken]}.`);
  }
  return {
    ok: true,
    input: {
      locationName: d.name,
      phone: d.phone,
      active: draft.visible,
      primary: draft.visible && draft.main,
      timezone: d.timezone,
      address: {
        addressLine1: d.line1, addressLine2: d.line2, city: d.city, region: d.region, postalCode: d.postalCode, formattedAddress: d.shownAs,
        ...(position && d.position !== before ? position : {}),
        ...(before && !position ? { clearCoordinates: true } : {}),
      },
      // No hours at all reads as "Opening hours not provided" in the app.
      hours: !draft.withHours ? [] : draft.days.map((day, i) => ({
        dayOfWeek: i + 1, closed: !day.open, openTime: day.open ? day.from : null, closeTime: day.open ? day.to : null,
      })),
    },
  };
}

// ---------------------------------------------------------------- how a location reads

export function locationName(l: BusinessLocation): string {
  return l.locationName || l.address.city || l.address.addressLine1 || l.address.formattedAddress || "Location";
}

export function addressText({ address: a }: BusinessLocation): string {
  return a.formattedAddress || [a.addressLine1, a.addressLine2, a.city, a.region, a.postalCode].filter(Boolean).join(", ");
}

/** "Monday to Friday", "09:00 to 19:00"; days in a row with the same hours share a line. Empty without hours. */
export function hoursLines(hours: readonly OpeningHours[]): { days: string; text: string }[] {
  if (hours.length === 0) return [];
  const texts = WEEKDAYS.map((_, i) => {
    const day = hours.find((h) => h.dayOfWeek === i + 1);
    if (!day || day.closed || !day.openTime || !day.closeTime) return "Closed";
    const [from, to] = [day.openTime.slice(0, 5), day.closeTime.slice(0, 5)];
    return from === to ? "Open 24 hours" : `${from} to ${to}`;
  });
  const lines: { days: string; text: string }[] = [];
  for (let from = 0; from < 7;) {
    let to = from;
    while (to < 6 && texts[to + 1] === texts[from]) to++;
    const days = to === from ? WEEKDAYS[from] : to - from === 6 ? "Every day" : `${WEEKDAYS[from]} ${to - from === 1 ? "and" : "to"} ${WEEKDAYS[to]}`;
    lines.push({ days, text: texts[from] });
    from = to + 1;
  }
  return lines;
}
