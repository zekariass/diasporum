/**
 * Display helpers for the Business Directory: friendly status labels and
 * tones, distances, addresses, ratings and opening hours.
 */
import type {
  Business,
  BusinessAddress,
  BusinessBranch,
  OpeningHour,
} from "../types/directory-types";
import { WEEKDAYS } from "./directory-validation";

export type DirectoryTone =
  | "primary"
  | "success"
  | "info"
  | "warning"
  | "error"
  | "neutral";

const STATUS_LABELS: Record<string, string> = {
  // profile lifecycle
  DRAFT: "Draft",
  PUBLISHED: "Published",
  DELETED: "Deleted",
  // verification
  UNVERIFIED: "Not verified",
  PENDING: "Verification pending",
  VERIFIED: "Verified",
  REJECTED: "Verification declined",
  REVOKED: "Verification revoked",
  // linked listings
  PENDING_REVIEW: "In review",
  PAUSED: "Paused",
  SOLD: "Sold",
  RENTED: "Rented",
  EXPIRED: "Expired",
  REMOVED: "Removed",
  CLOSED: "Closed",
};

const STATUS_TONES: Record<string, DirectoryTone> = {
  DRAFT: "warning",
  PUBLISHED: "success",
  DELETED: "error",
  UNVERIFIED: "neutral",
  PENDING: "warning",
  VERIFIED: "success",
  REJECTED: "error",
  REVOKED: "error",
  PENDING_REVIEW: "warning",
  PAUSED: "warning",
  SOLD: "info",
  RENTED: "info",
  EXPIRED: "neutral",
  REMOVED: "error",
  CLOSED: "neutral",
};

/** "PENDING_REVIEW" → "In review"; unknown codes become sentence case. */
export function statusLabel(status: string): string {
  if (STATUS_LABELS[status]) return STATUS_LABELS[status];
  const words = status.toLowerCase().replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function statusTone(status: string): DirectoryTone {
  return STATUS_TONES[status] ?? "neutral";
}

export function formatDistance(meters: number | null | undefined): string | null {
  if (meters == null || !Number.isFinite(meters)) return null;
  if (meters < 1000) return `${Math.max(1, Math.round(meters))} m away`;
  if (meters < 10000) return `${(meters / 1000).toFixed(1)} km away`;
  return `${Math.round(meters / 1000)} km away`;
}

/** "HH:mm" 24-hour → 12-hour label ("10:00 PM"), matching the design. */
export function formatClock(time: string | null | undefined): string | null {
  if (!time) return null;
  const [hours, minutes] = time.slice(0, 5).split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  const suffix = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 || 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/**
 * Card opening-status line from the server-computed fields:
 * "Open now · Closes 10:00 PM" / "Closed now · Opens 9:00 AM" (weekday added
 * when the next opening is on a later day). Null = no published hours.
 */
export function cardOpenStatus(
  business: Pick<
    Business,
    "openNow" | "openStatusTime" | "openStatusDay" | "openStatusWeekday"
  >,
): { open: boolean; label: string } | null {
  if (business.openNow == null) return null;
  const clock = formatClock(business.openStatusTime);
  const day = business.openStatusDay ?? 0;
  const weekday = day > 1 && business.openStatusWeekday
    ? `${business.openStatusWeekday} `
    : day === 1
      ? "tomorrow "
      : "";
  if (business.openNow) {
    return { open: true, label: `Open now${clock ? ` · Closes ${clock}` : ""}` };
  }
  return { open: false, label: `Closed now${clock ? ` · Opens ${weekday}${clock}` : ""}` };
}

export function formatRating(average: number | null, count: number): string {
  if (count <= 0) return "No reviews yet";
  return `${Number(average ?? 0).toFixed(1)} · ${count} review${count === 1 ? "" : "s"}`;
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function formatAddress(address: BusinessAddress): string | null {
  return (
    address.formattedAddress ||
    [
      address.addressLine1,
      address.addressLine2,
      address.city,
      address.region,
      address.postalCode,
    ]
      .filter(Boolean)
      .join(", ") ||
    null
  );
}

/** Maps search URL for a branch: coordinates when present, else the address. */
export function mapsUrl(address: BusinessAddress): string | null {
  const query =
    address.latitude != null && address.longitude != null
      ? `${address.latitude},${address.longitude}`
      : formatAddress(address);
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function formatHour(hour: OpeningHour): string {
  if (hour.closed) return "Closed";
  return `${hour.openTime?.slice(0, 5) ?? ""}–${hour.closeTime?.slice(0, 5) ?? ""}`;
}

export function weekdayName(dayOfWeek: number): string {
  return WEEKDAYS[dayOfWeek - 1] ?? "";
}

/** ISO weekday (1 = Monday) and HH:MM "now" in a branch's time zone. */
export function nowInZone(
  timezone: string,
  now: Date = new Date(),
): { dayOfWeek: number; time: string } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const weekday = parts.find((part) => part.type === "weekday")?.value;
    const hour = parts.find((part) => part.type === "hour")?.value;
    const minute = parts.find((part) => part.type === "minute")?.value;
    const index = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(weekday ?? "");
    if (index < 0 || !hour || !minute) return null;
    return { dayOfWeek: index + 1, time: `${hour.padStart(2, "0")}:${minute}` };
  } catch {
    return null;
  }
}

/**
 * "Open now · closes 17:00" / "Closed now" for a branch, or null when the
 * branch has no hours or the runtime can't resolve its time zone.
 */
export function openStatus(
  branch: Pick<BusinessBranch, "hours" | "timezone">,
  now: Date = new Date(),
): { open: boolean; label: string } | null {
  const status = branchStatus(branch, now);
  if (!status) return null;
  return {
    open: status.open,
    label: status.open
      ? `Open now${status.time ? ` · closes ${status.time}` : ""}`
      : `Closed now${status.time ? ` · opens ${status.dayPrefix}${status.time}` : ""}`,
  };
}

/**
 * Structured branch status used by the detail screen: open flag plus the
 * next time boundary (close when open, next open when closed), the number of
 * days ahead that boundary lands on, and a "tomorrow"/weekday prefix.
 */
export function branchStatus(
  branch: Pick<BusinessBranch, "hours" | "timezone">,
  now: Date = new Date(),
): { open: boolean; time: string | null; dayOffset: number; dayPrefix: string } | null {
  if (!branch.hours.length) return null;
  const current = nowInZone(branch.timezone, now);
  if (!current) return null;
  const isOpenAt = (hour: OpeningHour | undefined, time: string, overnightTail: boolean) => {
    if (!hour || hour.closed || !hour.openTime || !hour.closeTime) return false;
    const open = hour.openTime.slice(0, 5);
    const close = hour.closeTime.slice(0, 5);
    if (open < close) return !overnightTail && time >= open && time < close;
    // Overnight period (e.g. 18:00–02:00): today's evening or the next morning.
    return overnightTail ? time < close : time >= open;
  };
  const today = branch.hours.find((hour) => hour.dayOfWeek === current.dayOfWeek);
  const yesterdayDay = current.dayOfWeek === 1 ? 7 : current.dayOfWeek - 1;
  const yesterday = branch.hours.find((hour) => hour.dayOfWeek === yesterdayDay);
  if (isOpenAt(today, current.time, false)) {
    return { open: true, time: today?.closeTime?.slice(0, 5) ?? null, dayOffset: 0, dayPrefix: "" };
  }
  if (isOpenAt(yesterday, current.time, true)) {
    return { open: true, time: yesterday?.closeTime?.slice(0, 5) ?? null, dayOffset: 0, dayPrefix: "" };
  }
  for (let offset = 0; offset <= 7; offset++) {
    const boundaryDay = ((current.dayOfWeek - 1 + offset) % 7) + 1;
    const row = branch.hours.find((hour) => hour.dayOfWeek === boundaryDay);
    if (!row || row.closed || !row.openTime) continue;
    const open = row.openTime.slice(0, 5);
    // Same-day opening already passed — an open match would have returned above.
    if (offset === 0 && current.time >= open) {
      continue;
    }
    return {
      open: false,
      time: open,
      dayOffset: offset,
      dayPrefix:
        offset === 1 ? "tomorrow " : offset > 1 ? `${weekdayName(boundaryDay)} ` : "",
    };
  }
  return { open: false, time: null, dayOffset: 0, dayPrefix: "" };
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Banner width ÷ height — the profile header and the banner cropper share it so the crop is WYSIWYG. */
export const COVER_ASPECT = 2;
