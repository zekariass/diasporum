/**
 * Pure, display-only formatting for the Service Marketplace: friendly status
 * labels and tones for backend enums, money/budget, dates and durations.
 * No business rules live here — only how server values are presented.
 */

export type StatusToneKey =
  | "success"
  | "info"
  | "warning"
  | "error"
  | "neutral"
  | "primary";

const STATUS_LABELS: Record<string, string> = {
  // Requests
  DRAFT: "Draft",
  OPEN: "Open",
  PAUSED: "Paused",
  CLOSED: "Closed",
  EXPIRED: "Expired",
  CANCELLED: "Cancelled",
  REMOVED: "Removed",
  // Providers
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  VERIFIED: "Verified",
  UNVERIFIED: "Unverified",
  // Provider onboarding
  IN_PROGRESS: "In progress",
  SUBMITTED: "In review",
  APPROVED: "Approved",
  REJECTED: "Changes needed",
  // Quotes / responses
  SENT: "Sent",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  WITHDRAWN: "Withdrawn",
  SUPERSEDED: "Revised",
  PENDING: "Pending",
  // Engagements
  COMPLETION_SUBMITTED: "Awaiting confirmation",
  COMPLETED: "Completed",
  ISSUE_RAISED: "Issue raised",
  // Lead access
  REVOKED: "Revoked",
  // Response types
  INTEREST: "Interested",
  CONTACT: "Wants to talk",
};

const STATUS_TONES: Record<string, StatusToneKey> = {
  ACTIVE: "success",
  OPEN: "success",
  APPROVED: "success",
  VERIFIED: "success",
  COMPLETED: "success",
  ACCEPTED: "success",
  SENT: "info",
  IN_PROGRESS: "info",
  SUBMITTED: "info",
  COMPLETION_SUBMITTED: "info",
  INTEREST: "primary",
  CONTACT: "primary",
  DRAFT: "warning",
  PAUSED: "warning",
  PENDING: "warning",
  UNVERIFIED: "warning",
  ISSUE_RAISED: "warning",
  REMOVED: "error",
  REJECTED: "error",
  REVOKED: "error",
  SUSPENDED: "error",
  DECLINED: "error",
  CLOSED: "neutral",
  EXPIRED: "neutral",
  CANCELLED: "neutral",
  WITHDRAWN: "neutral",
  SUPERSEDED: "neutral",
};

/** "SOME_VALUE" → "Some value". */
export function humanizeEnum(value: string): string {
  const words = value.replace(/[_-]+/g, " ").trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : value;
}

/** Friendly label for any marketplace status / enum value. */
export function statusLabel(status: string | null | undefined): string {
  if (!status) return "";
  return STATUS_LABELS[status] ?? humanizeEnum(status);
}

/** Semantic tone for a status (mapped to theme tokens by the UI kit). */
export function statusToneKey(status: string | null | undefined): StatusToneKey {
  if (!status) return "neutral";
  return STATUS_TONES[status] ?? "primary";
}

// ------------------------------------------------------------------ money

function isCurrencyCode(code: string | null | undefined): code is string {
  return Boolean(code && /^[A-Za-z]{3}$/.test(code.trim()));
}

/**
 * Locale-aware money: "$1,250", "€49.50". Whole amounts drop the decimals.
 * Falls back to "1,250 XYZ" when Intl does not know the currency.
 */
export function formatMoney(
  amount: number | null | undefined,
  currencyCode?: string | null,
  locale?: string,
): string {
  if (amount == null || !Number.isFinite(amount)) return "—";
  const whole = Math.round(amount * 100) % 100 === 0;
  const digits = whole ? 0 : 2;
  if (isCurrencyCode(currencyCode)) {
    const code = currencyCode.trim().toUpperCase();
    try {
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency: code,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(amount);
    } catch {
      return `${amount.toLocaleString(locale, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })} ${code}`;
    }
  }
  return amount.toLocaleString(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/**
 * Request budget range: "$50 – $200", "From $50", "Up to $200", "$100".
 * Returns null when no budget was given.
 */
export function formatBudget(
  min: number | null | undefined,
  max: number | null | undefined,
  currencyCode?: string | null,
  locale?: string,
): string | null {
  const hasMin = min != null && Number.isFinite(min);
  const hasMax = max != null && Number.isFinite(max);
  if (hasMin && hasMax) {
    if (min === max) return formatMoney(min, currencyCode, locale);
    return `${formatMoney(min, currencyCode, locale)} – ${formatMoney(max, currencyCode, locale)}`;
  }
  if (hasMin) return `From ${formatMoney(min, currencyCode, locale)}`;
  if (hasMax) return `Up to ${formatMoney(max, currencyCode, locale)}`;
  return null;
}

// ------------------------------------------------------------------ dates

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses "YYYY-MM-DD" as a LOCAL date (no UTC day shift) or any ISO instant. */
export function parseServiceDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = DATE_ONLY.exec(value);
  const date = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "12 Mar 2026" (locale-aware). Unparseable input is returned unchanged. */
export function formatServiceDate(
  value: string | null | undefined,
  locale?: string,
): string {
  if (!value) return "";
  const date = parseServiceDate(value);
  if (!date) return value;
  return date.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** "12 Mar 2026, 14:30" (locale-aware). */
export function formatServiceDateTime(
  value: string | null | undefined,
  locale?: string,
): string {
  if (!value) return "";
  const date = parseServiceDate(value);
  if (!date) return value;
  return date.toLocaleString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", then a calendar date. */
export function timeAgo(
  value: string | null | undefined,
  now: number = Date.now(),
  locale?: string,
): string {
  const date = parseServiceDate(value);
  if (!date) return "";
  const seconds = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return formatServiceDate(value, locale);
}

/** Local calendar date "YYYY-MM-DD" → ISO instant at the END of that local day. */
export function endOfLocalDayIso(dateOnly: string): string {
  const match = DATE_ONLY.exec(dateOnly);
  if (!match) return dateOnly;
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    23,
    59,
    0,
  ).toISOString();
}

/** ISO instant / date → local "YYYY-MM-DD" for date pickers ("" if invalid). */
export function toLocalDateOnly(value: string | null | undefined): string {
  const date = parseServiceDate(value);
  if (!date) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

// ------------------------------------------------------------- durations

const DURATION_UNITS: Record<string, [string, string]> = {
  HOUR: ["hour", "hours"],
  DAY: ["day", "days"],
  WEEK: ["week", "weeks"],
  MONTH: ["month", "months"],
};

/** Plural unit label for a picker: "Hours", "Days"… */
export function durationUnitLabel(unit: string): string {
  const names = DURATION_UNITS[unit];
  return names ? humanizeEnum(names[1]) : humanizeEnum(unit);
}

/** "2 days", "1 hour"; null when no duration was given. */
export function formatDuration(
  value: number | null | undefined,
  unit: string | null | undefined,
): string | null {
  if (value == null || !unit) return null;
  const names = DURATION_UNITS[unit];
  if (!names) return `${value} ${humanizeEnum(unit).toLowerCase()}`;
  return `${value} ${value === 1 ? names[0] : names[1]}`;
}

// ------------------------------------------------------------- distance

export function formatKm(km: number | null | undefined): string | null {
  if (km == null || !Number.isFinite(km)) return null;
  return `${Number.isInteger(km) ? km : km.toFixed(1)} km`;
}
