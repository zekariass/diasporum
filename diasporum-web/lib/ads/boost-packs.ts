/** Checks and wording for boost packs. Type-only imports: unit-tested directly by Node. */
import type { BoostPackView, RateCardView } from "./types";

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

export function checkPack(raw: { views: string; days: string; storeProductId: string; active: boolean }): Checked<Omit<BoostPackView, "id">> {
  const views = Number(raw.views.replace(/[,\s]/g, ""));
  const days = Number(raw.days.trim());
  const storeProductId = raw.storeProductId.trim();
  if (!Number.isInteger(views) || views < 100 || views > 10_000_000) {
    return { ok: false, error: "Views must be a whole number from 100 to 10,000,000." };
  }
  if (!Number.isInteger(days) || days < 1 || days > 30) return { ok: false, error: "Days must be from 1 to 30." };
  if (!/^[A-Za-z0-9._:-]{1,200}$/.test(storeProductId)) {
    return { ok: false, error: "Enter the product ID exactly as in App Store Connect and Google Play Console." };
  }
  return { ok: true, value: { views, days, storeProductId, active: raw.active } };
}

/** What a pack's views cost at the global price per 1,000 views; null without one. */
export function packWorth(pack: Pick<BoostPackView, "views">, cards: readonly RateCardView[]): { amountMinor: number; currencyCode: string } | null {
  const rate = cards.find((c) => c.countryId === null && c.chargeModel === "CPM" && c.active);
  return rate ? { amountMinor: Math.ceil((pack.views * rate.rateMinor) / 1000), currencyCode: rate.currencyCode } : null;
}

const MESSAGES: Record<string, string> = {
  AD_BOOST_PACK_INVALID: "Check the views, the days and the product ID.",
  AD_BOOST_PACK_DUPLICATE: "Another pack already has this number of views or this product ID.",
  AD_BOOST_PACK_IN_USE: "Members still have to pay for boosts made with this pack. Switch it off instead, and delete it later.",
  AD_BOOST_PACK_NOT_FOUND: "That pack no longer exists. Reload the page.",
  PLATFORM_ADMIN_REQUIRED: "Your account no longer has platform-admin access.",
};

export function boostPackError(code: string, message: string): string {
  return MESSAGES[code] ?? `${message} (${code})`;
}
