/**
 * Client-side validation for the Business Directory forms. Rules mirror the
 * backend (BusinessDirectoryService / BusinessBranchService) so problems are
 * shown next to the field before a request is sent.
 */
import type { VisibilityScope } from "../types/directory-types";

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const NAME_MAX = 180;
export const DESCRIPTION_MAX = 8000;
export const EMAIL_MAX = 320;
export const TEXT_MAX = 4000;

/** Same patterns as the backend. */
export const PHONE_PATTERN = /^\+?[0-9][0-9 ()-]{6,24}$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** http(s) scheme plus a non-empty host (backend: URI scheme + host check). */
const WEBSITE_PATTERN = /^https?:\/\/[^\s/?#@]+(?:[/?#]\S*)?$/i;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

// ------------------------------------------------------------------ shared

export function phoneError(value: string): string | null {
  const phone = value.trim();
  if (!phone) return null;
  return PHONE_PATTERN.test(phone)
    ? null
    : "Use digits, spaces, ( ) or -, optionally starting with +. For example +49 30 1234567.";
}

export function emailError(value: string): string | null {
  const email = value.trim();
  if (!email) return null;
  return email.length <= EMAIL_MAX && EMAIL_PATTERN.test(email)
    ? null
    : "Enter a valid email address, such as hello@example.com.";
}

export function websiteError(value: string): string | null {
  const website = value.trim();
  if (!website) return null;
  if (WEBSITE_PATTERN.test(website)) return null;
  return /^[a-z][a-z0-9+.-]*:/i.test(website) && !/^https?:/i.test(website)
    ? "Only http:// and https:// websites are supported."
    : "Enter the full address, starting with https://";
}

/**
 * Parses a decimal typed by a person: accepts a comma decimal separator and
 * the Unicode minus some keyboards insert. Empty → null, invalid → NaN.
 */
export function parseDecimal(text: string): number | null {
  const cleaned = text.trim().replace(/−/g, "-").replace(",", ".");
  if (!cleaned) return null;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) return Number.NaN;
  return Number(cleaned);
}

export interface CoordinateErrors {
  latitude?: string;
  longitude?: string;
}

/** Latitude/longitude must be given together and within range. */
export function coordinateErrors(latitude: string, longitude: string): CoordinateErrors {
  const lat = parseDecimal(latitude);
  const lon = parseDecimal(longitude);
  const errors: CoordinateErrors = {};
  if (lat === null && lon === null) return errors;
  if (lat === null) errors.latitude = "Enter a latitude too, or clear the longitude.";
  else if (!Number.isFinite(lat) || lat < -90 || lat > 90)
    errors.latitude = "Latitude must be a number from -90 to 90.";
  if (lon === null) errors.longitude = "Enter a longitude too, or clear the latitude.";
  else if (!Number.isFinite(lon) || lon < -180 || lon > 180)
    errors.longitude = "Longitude must be a number from -180 to 180.";
  return errors;
}

let intlTimeZonesSupported: boolean | null = null;

function intlSupportsTimeZones(): boolean {
  if (intlTimeZonesSupported === null) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: "Europe/Berlin" }).format();
      intlTimeZonesSupported = true;
    } catch {
      intlTimeZonesSupported = false;
    }
  }
  return intlTimeZonesSupported;
}

/** True for an IANA zone such as Europe/Berlin (or UTC). */
export function validTimezone(value: string): boolean {
  const zone = value.trim();
  if (!zone) return false;
  // Newer runtimes accept fixed offsets ("+05:00"); the directory stores IANA ids only.
  if (/^[+-]\d{1,2}(?::?\d{2})?$/.test(zone)) return false;
  if (intlSupportsTimeZones()) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone }).format();
      return true;
    } catch {
      return false;
    }
  }
  // Runtime without time-zone data: accept well-formed IANA identifiers and
  // let the backend make the final call.
  return /^(?:UTC|GMT|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2})$/.test(zone);
}

export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** "9" → "09:00", "930" → "09:30", "9:5" stays as typed (invalid). */
export function normalizeTime(text: string): string {
  const value = text.trim().replace(".", ":");
  const match = /^(\d{1,2})(?::?(\d{2}))?$/.exec(value);
  if (!match) return value;
  const hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  if (hours > 23 || minutes > 59) return value;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function validTime(value: string): boolean {
  return TIME_PATTERN.test(value);
}

// ------------------------------------------------------------------ business

export interface BusinessFormState {
  name: string;
  description: string;
  categoryId: string | null;
  phone: string;
  email: string;
  websiteUrl: string;
  visibilityScope: VisibilityScope;
  communityId: string | null;
  selectedCommunityIds: string[];
  businessAccountId: string | null;
}

export type BusinessField =
  | "name"
  | "description"
  | "categoryId"
  | "phone"
  | "email"
  | "websiteUrl"
  | "communityId"
  | "selectedCommunityIds";

export type BusinessFieldErrors = Partial<Record<BusinessField, string>>;

/** Display order of business fields (first error wins in summaries). */
export const BUSINESS_FIELDS: BusinessField[] = [
  "name",
  "categoryId",
  "description",
  "phone",
  "email",
  "websiteUrl",
  "communityId",
  "selectedCommunityIds",
];

/**
 * Field problems for a business form. Managers now receive the current
 * community selection on edit, so SELECTED_COMMUNITIES always needs at least
 * one community, exactly as the backend requires.
 */
export function businessFieldErrors(state: BusinessFormState): BusinessFieldErrors {
  const errors: BusinessFieldErrors = {};
  const name = state.name.trim();
  if (!name) errors.name = "Enter the business name people will see.";
  else if (name.length > NAME_MAX) errors.name = `Use ${NAME_MAX} characters or fewer.`;
  const description = state.description.trim();
  if (!description) errors.description = "Describe what this business offers.";
  else if (description.length > DESCRIPTION_MAX)
    errors.description = `Use ${DESCRIPTION_MAX.toLocaleString("en")} characters or fewer.`;
  if (!state.categoryId) errors.categoryId = "Choose a category. It's needed to publish.";
  const phone = phoneError(state.phone);
  if (phone) errors.phone = phone;
  const email = emailError(state.email);
  if (email) errors.email = email;
  const website = websiteError(state.websiteUrl);
  if (website) errors.websiteUrl = website;
  if (state.visibilityScope === "COMMUNITY" && !state.communityId) {
    errors.communityId = "Choose the community that can see this profile.";
  }
  if (
    state.visibilityScope === "SELECTED_COMMUNITIES" &&
    state.selectedCommunityIds.length === 0
  ) {
    errors.selectedCommunityIds = "Choose at least one community.";
  }
  return errors;
}

export function firstError<K extends string>(
  errors: Partial<Record<K, string>>,
  order: readonly K[],
): string | null {
  for (const key of order) {
    if (errors[key]) return errors[key] as string;
  }
  return null;
}

/** First problem with a business form, or null (kept for existing callers). */
export function validateBusinessForm(state: BusinessFormState): string | null {
  return firstError(businessFieldErrors(state), BUSINESS_FIELDS);
}

/** Backend code → business form field, for server-side validation errors. */
export const BUSINESS_CODE_FIELDS: Record<string, BusinessField> = {
  NAME_INVALID: "name",
  DESCRIPTION_INVALID: "description",
  INVALID_CATEGORY: "categoryId",
  CATEGORY_NOT_FOUND: "categoryId",
  CATEGORY_REQUIRED: "categoryId",
  PHONE_INVALID: "phone",
  EMAIL_INVALID: "email",
  WEBSITE_INVALID: "websiteUrl",
  COMMUNITIES_REQUIRED: "selectedCommunityIds",
};

// ------------------------------------------------------------------ branch

export interface HourState {
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  closed: boolean;
}

export interface BranchValidationInput {
  addressLine1: string;
  city: string;
  formattedAddress: string;
  latitude: string;
  longitude: string;
  clearCoordinates?: boolean;
  timezone: string;
  hours: HourState[];
  phone?: string;
  /** False when the branch publishes no opening hours. */
  hoursEnabled?: boolean;
}

export interface BranchFieldErrors {
  address?: string;
  phone?: string;
  latitude?: string;
  longitude?: string;
  timezone?: string;
  /** Keyed by dayOfWeek (1 = Monday). */
  hours: Record<number, { open?: string; close?: string }>;
}

export function branchFieldErrors(
  state: BranchValidationInput,
  creating: boolean,
): BranchFieldErrors {
  const errors: BranchFieldErrors = { hours: {} };
  if (!state.addressLine1.trim() && !state.city.trim() && !state.formattedAddress.trim()) {
    errors.address = "Add a street address, a city or a full address.";
  }
  const phone = phoneError(state.phone ?? "");
  if (phone) errors.phone = phone;
  if (!state.timezone.trim()) errors.timezone = "Enter a time zone, such as Europe/Berlin.";
  else if (!validTimezone(state.timezone))
    errors.timezone = "Use a time zone name such as Europe/Berlin or America/New_York.";
  const clearing = !creating && Boolean(state.clearCoordinates);
  const coordinates = clearing ? {} : coordinateErrors(state.latitude, state.longitude);
  if (coordinates.latitude) errors.latitude = coordinates.latitude;
  if (coordinates.longitude) errors.longitude = coordinates.longitude;
  if (state.hoursEnabled !== false) {
    for (const hour of state.hours) {
      if (hour.closed) continue;
      const day: { open?: string; close?: string } = {};
      if (!validTime(hour.openTime)) day.open = "Use HH:MM, e.g. 09:00";
      if (!validTime(hour.closeTime)) day.close = "Use HH:MM, e.g. 17:00";
      if (day.open || day.close) errors.hours[hour.dayOfWeek] = day;
    }
  }
  return errors;
}

export function hasBranchErrors(errors: BranchFieldErrors): boolean {
  return Boolean(
    errors.address ||
      errors.phone ||
      errors.latitude ||
      errors.longitude ||
      errors.timezone ||
      Object.keys(errors.hours).length,
  );
}

/** First problem with a branch form as a sentence, or null. */
export function validateBranchForm(
  state: BranchValidationInput,
  creating: boolean,
): string | null {
  const errors = branchFieldErrors(state, creating);
  if (errors.address) return errors.address;
  if (errors.phone) return `Branch phone: ${errors.phone}`;
  if (errors.timezone) return errors.timezone;
  if (errors.latitude || errors.longitude) {
    const lat = parseDecimal(state.latitude);
    const lon = parseDecimal(state.longitude);
    if ((lat === null) !== (lon === null)) {
      return "Enter both latitude and longitude, or leave both empty.";
    }
    return (errors.latitude ?? errors.longitude) as string;
  }
  for (const hour of state.hours) {
    const day = errors.hours[hour.dayOfWeek];
    if (!day) continue;
    const name = WEEKDAYS[hour.dayOfWeek - 1];
    if (day.open) return `${name} opening time must be HH:MM (24-hour).`;
    return `${name} closing time must be HH:MM (24-hour).`;
  }
  return null;
}
