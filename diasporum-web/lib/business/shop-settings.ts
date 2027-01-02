import { currencyExponent, fromMinor, toMinor } from "./currency.ts";
import { money, plural } from "./format.ts";
import type { StatusLook } from "./labels.ts";
import { isUuid } from "./paths.ts";
import type { Money, MyCommunity, ShippingMethod, ShippingProfile, ShippingZone, SellerShopDetail, ShopCommunity } from "./types.ts";

/** Shop settings: what each form holds, what is sent for it, and how the settings read. */

type Failed = { ok: false; error: string };
type Result<T> = ({ ok: true } & T) | Failed;

const fail = (error: string): Failed => ({ ok: false, error });
const BROKEN = "Something is off with this page. Reload it and try again.";

/** The named texts of a form that came from the browser, or null when one is missing. */
export function texts<K extends string>(form: unknown, keys: readonly K[]): Record<K, string> | null {
  if (typeof form !== "object" || form === null) return null;
  const f = form as Record<string, unknown>;
  if (keys.some((key) => typeof f[key] !== "string")) return null;
  return Object.fromEntries(keys.map((key) => [key, (f[key] as string).trim()])) as Record<K, string>;
}

const ids = (value: unknown): string[] | null => (Array.isArray(value) && value.every(isUuid) ? [...new Set(value)] : null);

/** A whole number of days, null when blank, NaN when it isn't one. */
const daysOf = (text: string) => (text === "" ? null : /^\d{1,3}$/.test(text) ? Number(text) : Number.NaN);

/** Kilograms and centimetres as typed; grams and millimetres as stored. */
export const shown = (value: number | null, decimals: number) => (value === null ? "" : String(value / 10 ** decimals));

/** Null when blank, NaN when it isn't a size above 0. */
export function sizeOf(text: string, decimals: number): number | null {
  if (text === "") return null;
  const value = toMinor(text, decimals);
  return value === null || value < 1 || value > 2_000_000 ? Number.NaN : value;
}

// ---------------------------------------------------------------- the shop itself

const STATUS: Record<string, StatusLook> = {
  DRAFT: { label: "Not open yet", tone: "grey" },
  PENDING_REVIEW: { label: "In review", tone: "amber" },
  ACTIVE: { label: "Open", tone: "green" },
  PAUSED: { label: "Paused", tone: "grey" },
  REJECTED: { label: "Not approved", tone: "red" },
  SUSPENDED: { label: "Stopped by Dyaspor", tone: "red" },
};

export function shopStatus(status: string): StatusLook {
  return STATUS[status] ?? { label: "Closed", tone: "grey" };
}

/** What can be done with the shop as a whole. A paused shop that changed has to be checked again before it opens. */
export function shopMove({ status, publishedAt }: { status: string; publishedAt: string | null }): "pause" | "open" | "submit" | null {
  if (status === "ACTIVE") return "pause";
  if (status === "PAUSED" && publishedAt) return "open";
  return ["DRAFT", "REJECTED", "PAUSED"].includes(status) ? "submit" : null;
}

const MISSING: readonly { key: string; text: string; /** One of the settings pages. */ page?: string; link?: string }[] = [
  { key: "SHIPPING_PROFILE", text: "Say where you send parcels from.", page: "dispatch", link: "Add the address" },
  { key: "SHIPPING_METHODS", text: "Add at least one way to deliver.", page: "delivery/new", link: "Add a delivery area" },
  { key: "RETURNS_POLICY", text: "Write your rules for returns.", page: "rules/returns", link: "Write them" },
  { key: "PAYMENT_ACCOUNT", text: "Say where your money should go, so that buyers can pay you.", link: "Payout accounts" },
  { key: "SELLER_ACTIVE", text: "Dyaspor still has to approve you as a seller." },
  { key: "MARKET_CHECKOUT", text: "Dyaspor hasn't opened buying in your shop's country yet." },
];

/** What still keeps buyers from ordering, the seller's own part first. */
export function missingSteps({ readiness }: Pick<SellerShopDetail, "readiness">) {
  const open = new Set(readiness.filter((r) => !r.ok).map((r) => r.key));
  return MISSING.filter((m) => open.has(m.key));
}

/** Without these the shop can't be sent for review or opened again. */
export const setupIsDone = (detail: Pick<SellerShopDetail, "readiness">) => !missingSteps(detail).some((m) => m.page);

export const MAX_SHOP_PHOTOS = 8;

export interface ShopDraft {
  name: string;
  description: string;
  /** Media ids; "" for none. */
  logo: string;
  cover: string;
  photos: string[];
}

export function draftFromShop(d: SellerShopDetail): ShopDraft {
  return {
    name: d.shop.name,
    description: d.shop.description ?? "",
    logo: d.logoMediaId ?? "",
    cover: d.coverMediaId ?? "",
    photos: d.gallery.map((g) => g.mediaId),
  };
}

export interface ShopText {
  name: string;
  description: string | null;
}

export interface ShopMedia {
  logoMediaId: string | null;
  coverMediaId: string | null;
  galleryMediaIds: string[];
}

/** The parts that changed; null for a part that stayed the same, which would needlessly send the shop for review. */
export function shopInput(form: unknown, stored: SellerShopDetail): Result<{ text: ShopText | null; media: ShopMedia | null }> {
  const d = texts(form, ["name", "description", "logo", "cover"]);
  const photos = ids((form as { photos?: unknown } | null)?.photos);
  if (!d || !photos || [d.logo, d.cover].some((id) => id !== "" && !isUuid(id))) return fail(BROKEN);
  if (!d.name || d.name.length > 160) return fail("Give the shop a name of up to 160 characters.");
  if (d.description.length > 4000) return fail("The description can have up to 4,000 characters.");
  const old = draftFromShop(stored);
  if (photos.length > Math.max(MAX_SHOP_PHOTOS, old.photos.length)) return fail(`A shop can show ${MAX_SHOP_PHOTOS} photos next to the logo and the cover.`);
  const sameText = d.name === old.name.trim() && d.description === old.description.trim();
  const sameMedia = d.logo === old.logo && d.cover === old.cover && photos.join() === old.photos.join();
  return {
    ok: true,
    text: sameText ? null : { name: d.name, description: d.description || null },
    media: sameMedia ? null : { logoMediaId: d.logo || null, coverMediaId: d.cover || null, galleryMediaIds: photos },
  };
}

/** Whether saving this hides an open shop until it is checked again. */
export function needsReview(draft: ShopDraft, stored: ShopDraft): boolean {
  return draft.name.trim() !== stored.name.trim() || draft.description.trim() !== stored.description.trim()
    || draft.logo !== stored.logo || draft.cover !== stored.cover || draft.photos.join() !== stored.photos.join();
}

// ---------------------------------------------------------------- where parcels leave from

const DISPATCH = ["countryId", "line1", "line2", "city", "region", "postalCode", "minDays", "maxDays", "weight", "length", "width", "height"] as const;

export type DispatchDraft = Record<(typeof DISPATCH)[number], string> & {
  /** Buyers see the town. */
  showTown: boolean;
};

export function draftFromDispatch(stored: ShippingProfile | null, countryId: string, showTown: boolean): DispatchDraft {
  const a = stored?.origin;
  return {
    countryId: a?.countryId ?? countryId,
    line1: a?.line1 ?? "", line2: a?.line2 ?? "", city: a?.city ?? "", region: a?.region ?? "", postalCode: a?.postalCode ?? "",
    minDays: String(stored?.handlingMinDays ?? 1),
    maxDays: String(stored?.handlingMaxDays ?? 3),
    weight: shown(stored?.defaultWeightGrams ?? null, 3),
    length: shown(stored?.defaultLengthMm ?? null, 1),
    width: shown(stored?.defaultWidthMm ?? null, 1),
    height: shown(stored?.defaultHeightMm ?? null, 1),
    showTown,
  };
}

export function dispatchInput(form: unknown): Result<{ input: Record<string, unknown>; showTown: boolean }> {
  const d = texts(form, DISPATCH);
  const showTown = (form as { showTown?: unknown } | null)?.showTown;
  if (!d || typeof showTown !== "boolean") return fail(BROKEN);
  if (!isUuid(d.countryId)) return fail("Choose the country.");
  if (!d.line1 || !d.city) return fail("Add the street and the city.");
  if (d.line1.length > 240 || d.line2.length > 240 || d.city.length > 120 || d.region.length > 120 || d.postalCode.length > 40) return fail("Part of the address is too long.");
  const [min, max] = [daysOf(d.minDays), daysOf(d.maxDays)];
  if (min === null || max === null || Number.isNaN(min) || Number.isNaN(max) || max > 60) return fail("Say how many days you need to send an order, up to 60.");
  if (max < min) return fail("The longest time can't be shorter than the shortest.");
  const weight = sizeOf(d.weight, 3);
  const [length, width, height] = [d.length, d.width, d.height].map((side) => sizeOf(side, 1));
  if (Number.isNaN(weight)) return fail("The weight must be a number of kilograms, such as 0.5.");
  if ([length, width, height].some(Number.isNaN)) return fail("The sizes must be numbers of centimetres, such as 30.");
  return {
    ok: true,
    showTown,
    input: {
      origin: { countryId: d.countryId, line1: d.line1, line2: d.line2 || null, city: d.city, region: d.region || null, postalCode: d.postalCode || null },
      handlingMinDays: min, handlingMaxDays: max,
      defaultWeightGrams: weight, defaultLengthMm: length, defaultWidthMm: width, defaultHeightMm: height,
    },
  };
}

/** "3 to 5 days", "1 day" */
export function daysText(min: number, max: number): string {
  return max > min ? `${min} to ${plural(max, "day")}` : plural(min, "day");
}

export function addressLines({ origin: a }: ShippingProfile): string {
  return [a.line1, a.line2, a.city, a.region, a.postalCode, a.countryName].filter(Boolean).join(", ");
}

// ---------------------------------------------------------------- delivery areas

export interface AreaDraft {
  name: string;
  countryIds: string[];
}

export function areaInput(form: unknown): Result<{ input: AreaDraft }> {
  const d = texts(form, ["name"]);
  const countryIds = ids((form as { countryIds?: unknown } | null)?.countryIds);
  if (!d || !countryIds) return fail(BROKEN);
  if (!d.name || d.name.length > 120) return fail("Give the area a name of up to 120 characters.");
  if (countryIds.length === 0) return fail("Choose at least one country.");
  return { ok: true, input: { name: d.name, countryIds } };
}

/** "United Kingdom and Ireland", "France, Germany and 12 more" */
export function countryList(names: readonly string[], most = 4): string {
  if (names.length < 2) return names.join("");
  const [first, last] = names.length > most ? [names.slice(0, most - 1), `${names.length - most + 1} more`] : [names.slice(0, -1), names[names.length - 1]];
  return `${first.join(", ")} and ${last}`;
}

// ---------------------------------------------------------------- ways to deliver

export const METHOD_KINDS = [
  { value: "FLAT_RATE", label: "One price", detail: "Every order costs the same to send." },
  { value: "WEIGHT_BASED", label: "By weight", detail: "A start price, and more for each kilogram begun." },
  { value: "FREE_ABOVE_THRESHOLD", label: "Free for bigger orders", detail: "One price, and free from an amount you choose." },
  { value: "FREE", label: "Free", detail: "You pay for the delivery." },
  { value: "EXTERNAL_CARRIER", label: "Your own courier", detail: "Someone you arrange yourself. Put 0 if it is free." },
  { value: "SHIPPO_CALCULATED", label: "Live prices", detail: "Delivery companies give a price for each order." },
] as const;

export type MethodKind = (typeof METHOD_KINDS)[number]["value"];

const METHOD = ["name", "kind", "price", "perKg", "freeFrom", "heaviest", "minDays", "maxDays"] as const;

export type MethodDraft = Record<(typeof METHOD)[number], string>;

/** Which amounts a kind of delivery asks for. */
export function methodAsks(kind: string) {
  const live = kind === "SHIPPO_CALCULATED";
  return { price: !live && kind !== "FREE", perKg: kind === "WEIGHT_BASED", freeFrom: kind === "FREE_ABOVE_THRESHOLD", days: !live };
}

export function draftFromMethod(stored: ShippingMethod | null, currency: string): MethodDraft {
  const exponent = currencyExponent(stored?.currencyCode ?? currency);
  const amount = (minor: number | null | undefined) => (minor === null || minor === undefined ? "" : fromMinor(minor, exponent));
  const r = stored?.rules;
  return {
    name: stored?.name ?? "",
    kind: stored?.methodType ?? "FLAT_RATE",
    price: amount(r?.baseRateMinor),
    perKg: amount(r?.perKgRateMinor),
    freeFrom: amount(r?.freeAboveMinor),
    heaviest: shown(r?.maxWeightGrams ?? null, 3),
    minDays: r?.transitMinDays?.toString() ?? "",
    maxDays: r?.transitMaxDays?.toString() ?? "",
  };
}

/** `currency`: the method's own, or the one of the shop's country for a new method. */
export function methodInput(form: unknown, currency: string): Result<{ input: Record<string, unknown> }> {
  const d = texts(form, METHOD);
  if (!d || !METHOD_KINDS.some((k) => k.value === d.kind)) return fail(BROKEN);
  if (!d.name || d.name.length > 120) return fail("Give it a name of up to 120 characters. Buyers see it when they pay.");
  const asks = methodAsks(d.kind);
  const exponent = currencyExponent(currency);
  const like = exponent === 0 ? "a whole number" : `an amount like ${fromMinor(499, 2)}`;
  const price = asks.price ? toMinor(d.price, exponent) : null;
  const perKg = asks.perKg ? toMinor(d.perKg, exponent) : null;
  const freeFrom = asks.freeFrom ? toMinor(d.freeFrom, exponent) : null;
  if (asks.price && price === null) return fail(`The price must be ${like}.`);
  if (asks.perKg && perKg === null) return fail(`The price for each kilogram must be ${like}.`);
  if (asks.freeFrom && !freeFrom) return fail("Say from which amount delivery is free.");
  const heaviest = asks.perKg ? sizeOf(d.heaviest, 3) : null;
  if (Number.isNaN(heaviest)) return fail("The heaviest order must be a number of kilograms, such as 20.");
  const [min, max] = asks.days ? [daysOf(d.minDays), daysOf(d.maxDays)] : [null, null];
  if (Number.isNaN(min) || Number.isNaN(max)) return fail("The delivery time must be a whole number of days.");
  if ((min === null) !== (max === null)) return fail("Fill in both delivery times, or leave both empty.");
  if (min !== null && max !== null && max < min) return fail("The longest delivery time can't be shorter than the shortest.");
  return {
    ok: true,
    input: {
      name: d.name,
      methodType: d.kind,
      currencyCode: asks.price ? currency : null,
      rules: {
        // The days are kept next to the price, so free delivery with days needs a price of 0.
        baseRateMinor: d.kind === "FREE" && min !== null ? 0 : price,
        perKgRateMinor: perKg, freeAboveMinor: freeFrom, maxWeightGrams: heaviest, transitMinDays: min, transitMaxDays: max,
      },
    },
  };
}

/** What buyers pay: "£4.99", "£3.00 and £1.50 for each kg begun", "£4.99, free from £50.00". */
export function methodPrice({ methodType, currencyCode, rules: r }: ShippingMethod, currency: string): string {
  const code = currencyCode ?? currency;
  const text = (amountMinor: number) => money({ amountMinor, currencyCode: code, exponent: currencyExponent(code) } satisfies Money);
  if (methodType === "FREE") return "Free";
  if (methodType === "SHIPPO_CALCULATED") return "Live prices";
  const base = r.baseRateMinor === null ? null : r.baseRateMinor === 0 && methodType !== "WEIGHT_BASED" ? "Free" : text(r.baseRateMinor);
  if (methodType === "FREE_ABOVE_THRESHOLD" && r.freeAboveMinor !== null) return base ? `${base}, free from ${text(r.freeAboveMinor)}` : `Only for orders from ${text(r.freeAboveMinor)}, free`;
  if (base === null) return "No price, so buyers can't choose it";
  return methodType === "WEIGHT_BASED" && r.perKgRateMinor !== null ? `${base} and ${text(r.perKgRateMinor)} for each kg begun` : base;
}

export function methodDays({ rules: { transitMinDays: min, transitMaxDays: max } }: ShippingMethod): string | null {
  return min === null ? null : daysText(min, max ?? min);
}

/** The zone and method asked for in an address, or null when they aren't there (any more). */
export function findMethod(zones: readonly ShippingZone[], zoneId: string, methodId: string): ShippingMethod | null {
  return zones.find((z) => z.id === zoneId)?.methods.find((m) => m.id === methodId) ?? null;
}

// ---------------------------------------------------------------- communities

export const MAX_SHOP_COMMUNITIES = 10;

export interface CommunitiesDraft {
  chosen: string[];
  /** "" for none. */
  home: string;
}

export interface CommunityChoice {
  id: string;
  name: string;
  /** Why it can't be added. Null when it can, or when the shop is in it already. */
  blocked: "PREMIUM" | null;
  member: boolean;
  /** It can be the shop's home community. */
  canBeHome: boolean;
}

/**
 * What this person can choose from, as the backend decides it: communities they belong to, of which only
 * their own home community is free, and every community the shop is in already, whoever added it.
 */
export function communityChoices(mine: readonly MyCommunity[], stored: readonly ShopCommunity[], premium: boolean): CommunityChoice[] {
  const own = mine.map((c): CommunityChoice => {
    const link = stored.find((s) => s.communityId === c.communityId);
    const free = premium || c.accessType === "DEFAULT";
    return { id: c.communityId, name: c.communityName, member: true, blocked: free || link ? null : "PREMIUM", canBeHome: free || link?.home === true };
  });
  const others = stored.filter((s) => !mine.some((c) => c.communityId === s.communityId))
    .map((s): CommunityChoice => ({ id: s.communityId, name: s.name, member: false, blocked: null, canBeHome: s.home }));
  return [...own, ...others];
}

export const draftFromCommunities = (stored: readonly ShopCommunity[]): CommunitiesDraft => ({
  chosen: stored.map((c) => c.communityId), home: stored.find((c) => c.home)?.communityId ?? "",
});

/** Ticks a community or takes it away. The home community goes with it. */
export function toggleCommunity({ chosen, home }: CommunitiesDraft, id: string, on: boolean): CommunitiesDraft {
  const rest = chosen.filter((c) => c !== id);
  return on ? { chosen: [...rest, id], home } : { chosen: rest, home: home === id ? "" : home };
}

export function communitiesInput(form: unknown): Result<{ input: { communityIds: string[]; homeCommunityId: string | null } }> {
  const f = texts(form, ["home"]);
  const chosen = f && ids((form as Record<string, unknown>).chosen);
  if (!chosen || (f.home !== "" && !chosen.includes(f.home))) return fail(BROKEN);
  if (chosen.length > MAX_SHOP_COMMUNITIES) return fail(`A shop can be in up to ${MAX_SHOP_COMMUNITIES} communities.`);
  return { ok: true, input: { communityIds: chosen, homeCommunityId: f.home || null } };
}

// ---------------------------------------------------------------- rules buyers can read

export const SHOP_RULES = [
  { slug: "returns", type: "RETURNS", label: "Returns", detail: "How long buyers have to send something back, who pays for that, and what can't come back. Your shop needs this one." },
  { slug: "delivery", type: "SHIPPING", label: "Delivery", detail: "When you send orders, who delivers them, and what happens when a parcel is late or lost." },
  { slug: "cancelling", type: "CANCELLATION", label: "Cancelling", detail: "Until when a buyer can cancel an order, and how." },
  { slug: "refunds", type: "REFUNDS", label: "Refunds", detail: "How and when buyers get their money back." },
  { slug: "terms", type: "TERMS", label: "Terms of sale", detail: "Anything else buyers agree to when they order." },
  { slug: "privacy", type: "PRIVACY", label: "Privacy", detail: "What you do with buyers' names, addresses and other details." },
] as const;

export function shopRule(slug: string) {
  return SHOP_RULES.find((r) => r.slug === slug) ?? null;
}

export function ruleText(form: unknown): Result<{ text: string }> {
  const text = typeof form === "string" ? form.trim() : "";
  if (!text) return fail("Write something first.");
  return text.length > 20_000 ? fail("This can have up to 20,000 characters.") : { ok: true, text };
}
