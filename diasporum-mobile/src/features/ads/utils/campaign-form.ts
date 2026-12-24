/**
 * Campaign editor form model — string fields for inputs, converted to the
 * backend `CampaignInput` on save. Validation mirrors AdCampaignService so
 * mistakes are caught inline; the backend remains authoritative.
 *
 * Pricing is deliberately split into `pricingModel` (FIXED_FEE or
 * PREPAID_BUDGET) and `chargeModel` (FLAT, CPM or CPC): CPM/CPC describe how
 * prepaid delivery is charged, not how the campaign is funded. Prices themselves
 * are platform-owned (rate cards) — the form carries no bid, fee or currency.
 */

import type {
  CampaignInput,
  CampaignObjective,
  CampaignView,
  ChargeModel,
  PricingModel,
  TargetInput,
} from "../types/advertiser-types";
import { fromMinor, toMinor } from "./ad-money";

export type CampaignKind = "STANDARD" | "MARKETPLACE_AD";

export interface CampaignFormState {
  businessAccountId: string | null;
  name: string;
  description: string;
  campaignKind: CampaignKind;
  objective: CampaignObjective;
  pricingModel: PricingModel;
  chargeModel: ChargeModel;
  budget: string;
  dailyBudget: string;
  /** YYYY-MM-DD and HH:mm in the campaign timezone. */
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  timezone: string;
  frequencyCapCount: string;
  frequencyCapWindowHours: string;
  placements: string[];
  targets: TargetInput[];
}

export type CampaignFormErrors = Partial<Record<keyof CampaignFormState, string>>;

export const OBJECTIVES: { value: CampaignObjective; label: string }[] = [
  { value: "AWARENESS", label: "Awareness" },
  { value: "TRAFFIC", label: "Traffic" },
  { value: "ENGAGEMENT", label: "Engagement" },
  { value: "LEADS", label: "Leads" },
  { value: "CONVERSIONS", label: "Conversions" },
];

export const CAMPAIGN_KINDS: { value: CampaignKind; label: string; hint: string }[] = [
  { value: "STANDARD", label: "Standard", hint: "A general Diasporum advertising campaign." },
  { value: "MARKETPLACE_AD", label: "Marketplace ad", hint: "A campaign intended for marketplace placements." },
];

export const PRICING_MODELS: { value: PricingModel; label: string; hint: string }[] = [
  { value: "FIXED_FEE", label: "Fixed fee", hint: "Pay one fixed amount for the campaign schedule." },
  { value: "PREPAID_BUDGET", label: "Prepaid budget", hint: "Fund delivery in advance and spend as ads are delivered." },
];

export const CHARGE_MODELS: { value: Exclude<ChargeModel, "FLAT">; label: string; hint: string }[] = [
  { value: "CPM", label: "CPM", hint: "Cost per 1,000 billable impressions." },
  { value: "CPC", label: "CPC", hint: "Cost per valid click." },
];

export const GEO_DIMENSIONS = ["COMMUNITY", "ORIGIN_COUNTRY", "DESTINATION_COUNTRY"] as const;
export const MAX_FREQUENCY_WINDOW_HOURS = 168;

export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Local calendar date of a Date, as YYYY-MM-DD. */
export function toDateInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local clock time of a Date, as HH:mm. */
export function toTimeInput(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** YYYY-MM-DD → local-midnight Date, or null when malformed. */
export function parseDateInput(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}

/** HH:mm in 24-hour time, or null when malformed. */
export function parseTimeInput(value: string): { hours: number; minutes: number } | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  return m ? { hours: Number(m[1]), minutes: Number(m[2]) } : null;
}

function zoneParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")) % 24,
    minute: Number(get("minute")),
  };
}

/**
 * Converts a wall-clock date/time in an IANA zone to a UTC instant. Uses the
 * standard two-pass Intl offset calculation; no timezone database dependency
 * is needed because the platform supplies Intl data.
 */
export function zonedDateTimeToDate(
  dateValue: string,
  timeValue: string,
  timezone: string,
): Date | null {
  const date = parseDateInput(dateValue);
  const time = parseTimeInput(timeValue);
  if (!date || !time || !validTimezone(timezone)) return null;
  let utc = Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    time.hours,
    time.minutes,
    0,
    0,
  );
  for (let pass = 0; pass < 3; pass += 1) {
    const zoned = zoneParts(new Date(utc), timezone);
    const representedAsUtc = Date.UTC(
      zoned.year,
      zoned.month - 1,
      zoned.day,
      zoned.hour,
      zoned.minute,
      0,
      0,
    );
    const correction = representedAsUtc - utc;
    if (correction === 0) break;
    utc -= correction;
  }
  return new Date(utc);
}

/** UTC instant → YYYY-MM-DD/HH:mm wall-clock fields in an IANA zone. */
export function dateTimeInputsInZone(
  instant: string,
  timezone: string,
): { date: string; time: string } {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime()) || !validTimezone(timezone)) {
    return { date: toDateInput(date), time: toTimeInput(date) };
  }
  const zoned = zoneParts(date, timezone);
  return {
    date: `${zoned.year}-${pad(zoned.month)}-${pad(zoned.day)}`,
    time: `${pad(zoned.hour)}:${pad(zoned.minute)}`,
  };
}

export function validTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value.trim() });
    return value.trim().length > 0;
  } catch {
    return false;
  }
}

function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function emptyCampaignForm(
  now: Date,
  businessAccountId: string | null = null,
): CampaignFormState {
  const timezone = deviceTimezone();
  const start = addHours(now, 1);
  const end = addDays(start, 7);
  return {
    businessAccountId,
    name: "",
    description: "",
    campaignKind: "STANDARD",
    objective: "AWARENESS",
    pricingModel: "FIXED_FEE",
    chargeModel: "FLAT",
    budget: "",
    dailyBudget: "",
    startDate: toDateInput(start),
    startTime: toTimeInput(start),
    endDate: toDateInput(end),
    endTime: toTimeInput(end),
    timezone,
    frequencyCapCount: "4",
    frequencyCapWindowHours: "24",
    placements: ["FEED_NATIVE"],
    targets: [],
  };
}

export function formFromCampaign(c: CampaignView): CampaignFormState {
  const timezone = c.timezone || deviceTimezone();
  const start = dateTimeInputsInZone(c.startsAt, timezone);
  const end = dateTimeInputsInZone(c.endsAt, timezone);
  return {
    businessAccountId: c.businessAccountId,
    name: c.name,
    description: c.description ?? "",
    campaignKind: c.campaignKind === "MARKETPLACE_AD" ? "MARKETPLACE_AD" : "STANDARD",
    objective: c.objective,
    pricingModel: c.pricingModel,
    chargeModel: c.chargeModel,
    budget: fromMinor(c.budgetLimitMinor, c.currencyCode),
    dailyBudget: fromMinor(c.dailyBudgetLimitMinor, c.currencyCode),
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    timezone,
    frequencyCapCount: c.frequencyCapCount == null ? "" : String(c.frequencyCapCount),
    frequencyCapWindowHours:
      c.frequencyCapWindowHours == null ? "" : String(c.frequencyCapWindowHours),
    placements: [...c.placements],
    targets: c.targets.map((t) => ({
      dimension: t.dimension,
      mode: t.mode,
      id: (t.communityId ?? t.countryId ?? t.interestId) as string,
    })),
  };
}

const positiveInt = (v: string) => /^\d+$/.test(v.trim()) && Number(v) > 0;

/**
 * Validates the form. {@code currency} is the rate-card currency of the selected
 * pricing option (from the pricing offer) — it only decides how budget decimals parse.
 */
export function validateCampaignForm(
  f: CampaignFormState,
  now: Date,
  currency: string = "USD",
): CampaignFormErrors {
  const e: CampaignFormErrors = {};
  const name = f.name.trim();
  if (!name) e.name = "Give your campaign a name.";
  else if (name.length > 200) e.name = "Keep the name under 200 characters.";
  if (f.description.trim().length > 5000) e.description = "Keep the description under 5,000 characters.";

  if (f.pricingModel === "PREPAID_BUDGET") {
    const budget = toMinor(f.budget, currency);
    if (budget === null || budget <= 0) e.budget = "Enter a total budget.";
    if (f.dailyBudget.trim()) {
      const daily = toMinor(f.dailyBudget, currency);
      if (daily === null || daily <= 0) e.dailyBudget = "Enter a valid daily limit or leave it blank.";
      else if (budget !== null && daily > budget)
        e.dailyBudget = "The daily limit can't be more than the total budget.";
    }
  }

  if (!validTimezone(f.timezone)) e.timezone = "Enter a valid IANA timezone, such as Europe/London.";
  const start = zonedDateTimeToDate(f.startDate, f.startTime, f.timezone);
  const end = zonedDateTimeToDate(f.endDate, f.endTime, f.timezone);
  if (!start) e.startDate = "Choose a valid start date and time.";
  if (!end) e.endDate = "Choose a valid end date and time.";
  if (start && end && end <= start) e.endDate = "The end time must be after the start time.";
  if (end && end <= now) e.endDate = "The end time has already passed.";

  const count = f.frequencyCapCount.trim();
  const windowHours = f.frequencyCapWindowHours.trim();
  if (count || windowHours) {
    if (!positiveInt(count)) e.frequencyCapCount = "Enter how many times, or clear both fields.";
    if (!positiveInt(windowHours) || Number(windowHours) > MAX_FREQUENCY_WINDOW_HOURS)
      e.frequencyCapWindowHours = `Enter 1–${MAX_FREQUENCY_WINDOW_HOURS} hours, or clear both fields.`;
  }

  if (f.placements.length === 0) e.placements = "Choose at least one placement.";
  const geoInclude = f.targets.some(
    (t) => t.mode === "INCLUDE" && (GEO_DIMENSIONS as readonly string[]).includes(t.dimension),
  );
  if (!geoInclude)
    e.targets = "Include at least one community, origin country or destination country.";
  return e;
}

/** Serializes the form for save. {@code currency} only parses budget decimals — the
 * server re-resolves the campaign currency from the rate card regardless. */
export function toCampaignInput(f: CampaignFormState, currency: string = "USD"): CampaignInput {
  const fixed = f.pricingModel === "FIXED_FEE";
  const start = zonedDateTimeToDate(f.startDate, f.startTime, f.timezone) as Date;
  const end = zonedDateTimeToDate(f.endDate, f.endTime, f.timezone) as Date;
  const count = f.frequencyCapCount.trim();
  const windowHours = f.frequencyCapWindowHours.trim();
  return {
    businessAccountId: f.businessAccountId,
    name: f.name.trim(),
    description: f.description.trim() || null,
    campaignKind: f.campaignKind,
    objective: f.objective,
    pricingModel: f.pricingModel,
    chargeModel: fixed ? "FLAT" : f.chargeModel,
    budgetLimitMinor: fixed ? null : toMinor(f.budget, currency),
    dailyBudgetLimitMinor: fixed || !f.dailyBudget.trim() ? null : toMinor(f.dailyBudget, currency),
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    timezone: f.timezone.trim(),
    frequencyCapCount: count ? Number(count) : null,
    frequencyCapWindowHours: windowHours ? Number(windowHours) : null,
    placements: [...f.placements],
    targets: f.targets.map((t) => ({ ...t })),
  };
}

/**
 * Billable days of a fixed-fee schedule — mirrors the backend: elapsed 24h periods
 * rounded up, minimum 1. Null when the schedule fields are not yet valid.
 */
export function billableDays(f: CampaignFormState): number | null {
  const start = zonedDateTimeToDate(f.startDate, f.startTime, f.timezone);
  const end = zonedDateTimeToDate(f.endDate, f.endTime, f.timezone);
  if (!start || !end || end <= start) return null;
  const seconds = Math.floor((end.getTime() - start.getTime()) / 1000);
  return Math.max(1, Math.ceil(seconds / 86400));
}

/** Adds, switches mode of, or removes a target; one rule per (dimension, id). */
export function upsertTarget(
  targets: TargetInput[],
  target: TargetInput,
): TargetInput[] {
  const rest = targets.filter((t) => !(t.dimension === target.dimension && t.id === target.id));
  return [...rest, target];
}

export function removeTarget(
  targets: TargetInput[],
  dimension: string,
  id: string,
): TargetInput[] {
  return targets.filter((t) => !(t.dimension === dimension && t.id === id));
}
