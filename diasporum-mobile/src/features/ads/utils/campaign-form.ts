/**
 * Campaign editor form model — string fields for inputs, converted to the
 * backend `CampaignInput` on save. Validation mirrors AdCampaignService so
 * mistakes are caught inline; the backend remains authoritative.
 *
 * Schedule: whole days in the device timezone (which becomes the campaign
 * timezone). Starts at 00:00 on the start date, ends at 00:00 after the end
 * date, so "1–7 March" runs for seven full days.
 */

import type {
  CampaignInput,
  CampaignObjective,
  CampaignView,
  TargetInput,
} from "../types/advertiser-types";
import { fromMinor, toMinor } from "./ad-money";

export type PricingChoice = "FIXED_FEE" | "CPM" | "CPC";

export interface CampaignFormState {
  businessAccountId: string | null;
  name: string;
  description: string;
  objective: CampaignObjective;
  pricing: PricingChoice;
  currencyCode: string;
  fixedFee: string;
  bid: string;
  budget: string;
  dailyBudget: string;
  /** YYYY-MM-DD in the campaign timezone. */
  startDate: string;
  endDate: string;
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

export const PRICING: { value: PricingChoice; label: string; hint: string }[] = [
  { value: "FIXED_FEE", label: "Fixed fee", hint: "One price for the whole schedule." },
  { value: "CPM", label: "Per 1,000 views", hint: "Pay per 1,000 counted impressions." },
  { value: "CPC", label: "Per click", hint: "Pay for each valid click." },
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

/** Local calendar date of an instant, as YYYY-MM-DD. */
export function toDateInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** YYYY-MM-DD → local-midnight Date, or null when malformed. */
export function parseDateInput(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function emptyCampaignForm(
  now: Date,
  currencyCode: string,
  businessAccountId: string | null = null,
): CampaignFormState {
  return {
    businessAccountId,
    name: "",
    description: "",
    objective: "AWARENESS",
    pricing: "FIXED_FEE",
    currencyCode,
    fixedFee: "",
    bid: "",
    budget: "",
    dailyBudget: "",
    startDate: toDateInput(now),
    endDate: toDateInput(addDays(now, 6)),
    timezone: deviceTimezone(),
    frequencyCapCount: "",
    frequencyCapWindowHours: "",
    placements: ["FEED_NATIVE"],
    targets: [],
  };
}

export function formFromCampaign(c: CampaignView): CampaignFormState {
  const pricing: PricingChoice =
    c.pricingModel === "FIXED_FEE" ? "FIXED_FEE" : c.chargeModel === "CPC" ? "CPC" : "CPM";
  // endsAt is exclusive (00:00 after the last day) — show the last day itself.
  const lastDay = new Date(new Date(c.endsAt).getTime() - 1);
  return {
    businessAccountId: c.businessAccountId,
    name: c.name,
    description: c.description ?? "",
    objective: c.objective,
    pricing,
    currencyCode: c.currencyCode,
    fixedFee: fromMinor(c.fixedFeeAmountMinor, c.currencyCode),
    bid: fromMinor(c.bidAmountMinor, c.currencyCode),
    budget: fromMinor(c.budgetLimitMinor, c.currencyCode),
    dailyBudget: fromMinor(c.dailyBudgetLimitMinor, c.currencyCode),
    startDate: toDateInput(new Date(c.startsAt)),
    endDate: toDateInput(lastDay),
    timezone: c.timezone || deviceTimezone(),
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

export function validateCampaignForm(f: CampaignFormState, now: Date): CampaignFormErrors {
  const e: CampaignFormErrors = {};
  const name = f.name.trim();
  if (!name) e.name = "Give your campaign a name.";
  else if (name.length > 200) e.name = "Keep the name under 200 characters.";
  if (f.description.trim().length > 5000) e.description = "Keep the description under 5,000 characters.";

  if (!/^[A-Z]{3}$/.test(f.currencyCode)) e.currencyCode = "Choose a currency.";
  const currency = f.currencyCode || "USD";

  if (f.pricing === "FIXED_FEE") {
    const fee = toMinor(f.fixedFee, currency);
    if (fee === null || fee <= 0) e.fixedFee = "Enter the fee, e.g. 25.00.";
  } else {
    const bid = toMinor(f.bid, currency);
    if (bid === null || bid <= 0)
      e.bid = f.pricing === "CPM" ? "Enter a price per 1,000 views." : "Enter a price per click.";
    const budget = toMinor(f.budget, currency);
    if (budget === null || budget <= 0) e.budget = "Enter a total budget.";
    if (f.dailyBudget.trim()) {
      const daily = toMinor(f.dailyBudget, currency);
      if (daily === null || daily <= 0) e.dailyBudget = "Enter a valid daily limit or leave it blank.";
      else if (budget !== null && daily > budget)
        e.dailyBudget = "The daily limit can't be more than the total budget.";
    }
  }

  const start = parseDateInput(f.startDate);
  const end = parseDateInput(f.endDate);
  if (!start) e.startDate = "Choose a start date.";
  if (!end) e.endDate = "Choose an end date.";
  if (start && end && end < start) e.endDate = "The end date must be on or after the start date.";
  if (end && addDays(end, 1) <= now) e.endDate = "The end date has already passed.";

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

export function toCampaignInput(f: CampaignFormState): CampaignInput {
  const currency = f.currencyCode;
  const fixed = f.pricing === "FIXED_FEE";
  const start = parseDateInput(f.startDate) as Date;
  const end = addDays(parseDateInput(f.endDate) as Date, 1);
  const count = f.frequencyCapCount.trim();
  const windowHours = f.frequencyCapWindowHours.trim();
  return {
    businessAccountId: f.businessAccountId,
    name: f.name.trim(),
    description: f.description.trim() || null,
    campaignKind: "STANDARD",
    objective: f.objective,
    pricingModel: fixed ? "FIXED_FEE" : "PREPAID_BUDGET",
    chargeModel: f.pricing === "FIXED_FEE" ? "FLAT" : f.pricing,
    bidAmountMinor: fixed ? null : toMinor(f.bid, currency),
    currencyCode: currency,
    fixedFeeAmountMinor: fixed ? toMinor(f.fixedFee, currency) : null,
    budgetLimitMinor: fixed ? null : toMinor(f.budget, currency),
    dailyBudgetLimitMinor: fixed || !f.dailyBudget.trim() ? null : toMinor(f.dailyBudget, currency),
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    timezone: f.timezone,
    frequencyCapCount: count ? Number(count) : null,
    frequencyCapWindowHours: windowHours ? Number(windowHours) : null,
    placements: [...f.placements],
    targets: f.targets.map((t) => ({ ...t })),
  };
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
