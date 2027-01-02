import type { CampaignView, CreativeView } from "../ads/types.ts";
import { amountLimits, adMoney, kindOfType, liveCreatives } from "./ads.ts";
import { currencyExponent, fromMinor, toMinor } from "./currency.ts";
import { fromLocal, toLocal } from "./event-time.ts";
import { isUuid, safeTimezone } from "./paths.ts";
import type { Place } from "./types.ts";

/**
 * Turns the ad form into what the backend takes. Saving replaces the whole campaign and the whole ad,
 * so what the form doesn't show is sent back as it was.
 */

/** Who sees the ad. People match when any of the chosen places fits. */
export const AD_AUDIENCES = [
  { value: "DESTINATION_COUNTRY", label: "Everyone in a country", detail: "All communities there, whatever their origin." },
  { value: "ORIGIN_COUNTRY", label: "Everyone from a country", detail: "Wherever they live now." },
  { value: "COMMUNITY", label: "Communities you choose", detail: "For example Ethiopians in the UK." },
] as const;

export type AdAudience = (typeof AD_AUDIENCES)[number]["value"];

export const MAX_PLACES = 20;

export interface AdDraft {
  /** Only the team sees it. */
  name: string;
  headline: string;
  text: string;
  button: string;
  audience: AdAudience;
  places: Place[];
  /** As typed, in whole currency units: "40" or "40.00". */
  budget: string;
  /** Date and time fields, on the clock of `timezone`. */
  starts: string;
  ends: string;
  timezone: string;
}

/** The listing the ad opens. */
export interface AdSource {
  type: string;
  id: string;
}

export interface AdRate {
  rateMinor: number;
  currencyCode: string;
}

export function newAdDraft(start: { title: string; button: string; audience: AdAudience; places: Place[]; rate: AdRate; timezone: string; now: Date }): AdDraft {
  const { title, rate, timezone, now } = start;
  const day = (n: number) => toLocal(new Date(now.getTime() + n * 86_400_000).toISOString(), timezone);
  return {
    name: title.slice(0, 200), headline: title.slice(0, 300), text: "", button: start.button, audience: start.audience, places: start.places,
    budget: amountText(rate.rateMinor * 10, rate.currencyCode),
    // A day for the check, then two weeks.
    starts: day(1), ends: day(15), timezone,
  };
}

/** "40" for a whole amount, else "12.50". */
export function amountText(amountMinor: number, currencyCode: string): string {
  return fromMinor(amountMinor, currencyExponent(currencyCode)).replace(/\.0+$/, "");
}

/**
 * The ad of a campaign this form can change without losing anything, or null. The app also makes ads
 * with their own pictures and links, other prices, and audiences with exceptions.
 */
export function editableAd(c: CampaignView): (CreativeView & { sourceType: string; sourceId: string }) | null {
  if (!["DRAFT", "REJECTED"].includes(c.status) || c.benefitFeatureKey === "POST_BOOST_FREE" || c.chargeModel !== "CPM") return null;
  const [ad, ...others] = liveCreatives(c);
  const { sourceType, sourceId } = ad ?? {};
  if (!sourceType || !sourceId || others.length > 0 || !kindOfType(sourceType) || ad.format !== "NATIVE_CARD") return null;
  if (ad.assets.length > 0 || ad.callToActionUrl) return null;
  const [first] = c.targets;
  const simple = c.targets.every((t) => t.mode === "INCLUDE" && t.dimension === first.dimension && t.dimension !== "INTEREST");
  return simple && c.targets.length <= MAX_PLACES ? { ...ad, sourceType, sourceId } : null;
}

export function draftFromCampaign(c: CampaignView, ad: CreativeView, names: ReadonlyMap<string, string>): AdDraft {
  const timezone = safeTimezone(c.timezone);
  const places = c.targets.map((t) => t.communityId ?? t.countryId ?? "").map((id) => ({ id, name: names.get(id) ?? "Unknown place" }));
  const dimension = c.targets[0]?.dimension;
  return {
    name: c.name, headline: ad.headline ?? "", text: ad.primaryText ?? "", button: ad.callToActionCode ?? "",
    audience: dimension && dimension !== "INTEREST" ? dimension : "DESTINATION_COUNTRY", places,
    budget: c.budgetLimitMinor === null ? "" : amountText(c.budgetLimitMinor, c.currencyCode),
    starts: toLocal(c.startsAt, timezone), ends: toLocal(c.endsAt, timezone), timezone,
  };
}

const TEXTS = ["name", "headline", "text", "button", "budget", "starts", "ends", "timezone"] as const;

/** The form as it came from the browser, or null when it isn't one. */
export function parseAdDraft(form: unknown): AdDraft | null {
  if (typeof form !== "object" || form === null) return null;
  const f = form as Record<string, unknown>;
  if (TEXTS.some((key) => typeof f[key] !== "string")) return null;
  const audience = AD_AUDIENCES.find((a) => a.value === f.audience)?.value;
  if (!audience || !Array.isArray(f.places) || f.places.length > MAX_PLACES) return null;
  const ids = f.places.map((p) => (p as Partial<Place> | null)?.id);
  if (!ids.every(isUuid)) return null;
  const texts = Object.fromEntries(TEXTS.map((key) => [key, f[key] as string])) as Pick<AdDraft, (typeof TEXTS)[number]>;
  return { ...texts, audience, places: [...new Set(ids)].map((id) => ({ id, name: "" })) };
}

type Result = { ok: true; campaign: Record<string, unknown>; ad: Record<string, unknown> } | { ok: false; error: string };

const fail = (error: string): Result => ({ ok: false, error });

export function buildAdInput(draft: AdDraft, context: {
  source: AdSource;
  /** What is saved already, when it is being changed. */
  stored: { campaign: CampaignView; ad: CreativeView } | null;
  rate: AdRate;
  /** Places in the app that are switched on. */
  placements: readonly string[];
  businessAccountId: string | null;
  now: Date;
}): Result {
  const { source, stored, rate, now } = context;
  const kind = kindOfType(source.type);
  if (!kind) return fail("Choose what to advertise.");

  const headline = draft.headline.trim();
  const text = draft.text.trim();
  const name = draft.name.trim() || headline;
  if (!headline || headline.length > 300) return fail("Give the ad a headline of up to 300 characters.");
  if (text.length > 2000) return fail("The text can have up to 2,000 characters.");
  if (name.length > 200) return fail("The name of the campaign can have up to 200 characters.");
  const buttons: readonly string[] = kind.buttons;
  if (!buttons.includes(draft.button) && draft.button !== (stored?.ad.callToActionCode ?? "")) return fail("Choose what the button says.");

  if (draft.places.length === 0) return fail(draft.audience === "COMMUNITY" ? "Choose at least one community." : "Choose at least one country.");

  const exponent = currencyExponent(rate.currencyCode);
  const budget = toMinor(draft.budget, exponent);
  const { min, max } = amountLimits("CPM", rate.rateMinor);
  if (budget === null) return fail("Say how much you want to spend.");
  if (budget < min || budget > max) return fail(`The budget can be from ${adMoney(min, rate.currencyCode)} to ${adMoney(max, rate.currencyCode)}.`);

  const timezone = safeTimezone(draft.timezone);
  const startsAt = fromLocal(draft.starts, timezone);
  const endsAt = fromLocal(draft.ends, timezone);
  if (!startsAt) return fail("Say when the ad starts.");
  if (!endsAt) return fail("Say when the ad ends.");
  if (endsAt <= startsAt) return fail("The ad must end after it starts.");
  if (endsAt <= now.toISOString()) return fail("The end must be in the future.");

  const old = stored?.campaign;
  const placements = old?.placements.length ? old.placements : kind.placements.filter((p) => context.placements.includes(p));
  const daily = old?.dailyBudgetLimitMinor ?? null;
  return {
    ok: true,
    campaign: {
      businessAccountId: context.businessAccountId,
      name,
      description: old?.description ?? null,
      campaignKind: old?.campaignKind ?? "STANDARD",
      objective: old?.objective ?? "TRAFFIC",
      pricingModel: "PREPAID_BUDGET",
      chargeModel: "CPM",
      budgetLimitMinor: budget,
      dailyBudgetLimitMinor: daily === null ? null : Math.min(daily, budget),
      startsAt, endsAt, timezone,
      // As in the app: nobody sees the same ad more than four times a day.
      frequencyCapCount: old ? old.frequencyCapCount : 4,
      frequencyCapWindowHours: old ? old.frequencyCapWindowHours : 24,
      placements,
      targets: draft.places.map((p) => ({ dimension: draft.audience, mode: "INCLUDE", id: p.id })),
    },
    ad: {
      name: stored?.ad.name || name,
      creativeType: "PROMOTED_CONTENT",
      format: "NATIVE_CARD",
      headline,
      primaryText: text || null,
      description: stored?.ad.description ?? null,
      callToActionCode: draft.button || null,
      callToActionUrl: null,
      languageCode: stored?.ad.languageCode ?? null,
      attributes: stored?.ad.attributes ?? {},
      assets: [],
      source,
    },
  };
}
