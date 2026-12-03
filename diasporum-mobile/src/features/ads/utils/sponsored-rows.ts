/**
 * Interleaves sponsored slots into a content list.
 *
 * The first ad goes after `firstAfter` content items, then one every `every`
 * items. Ads are placed between content items (never trailing past the end),
 * except that a non-empty list too short to reach the first slot shows one ad
 * after its last item, so small communities still see sponsored content. An
 * empty list shows no ads.
 */

import type { AdSlot } from "../types/ads-types";

export type SponsoredRow<T> =
  | { kind: "content"; key: string; item: T }
  | { kind: "ad"; key: string; slot: AdSlot };

export interface InterleaveOptions {
  firstAfter?: number;
  every?: number;
}

export const DEFAULT_FIRST_AFTER = 3;
export const DEFAULT_EVERY = 8;
/** Browse/list surfaces show fewer, later ads than the feed. */
export const LIST_FIRST_AFTER = 4;
export const LIST_EVERY = 10;

export function adKey(slot: AdSlot): string {
  return `ad:${slot.campaignId}:${slot.creativeId}`;
}

export function interleaveSponsored<T>(
  items: readonly T[],
  ads: readonly AdSlot[],
  keyOf: (item: T) => string,
  { firstAfter = DEFAULT_FIRST_AFTER, every = DEFAULT_EVERY }: InterleaveOptions = {},
): SponsoredRow<T>[] {
  const rows: SponsoredRow<T>[] = [];
  const step = Math.max(1, every);
  const first = Math.max(1, firstAfter);
  let next = first;
  let adIndex = 0;
  items.forEach((item, i) => {
    rows.push({ kind: "content", key: keyOf(item), item });
    const placed = i + 1;
    // Only insert when more content follows, so an ad never ends the list.
    if (placed === next && adIndex < ads.length && placed < items.length) {
      const slot = ads[adIndex++];
      rows.push({ kind: "ad", key: adKey(slot), slot });
      next += step;
    }
  });
  if (items.length > 0 && items.length <= first && ads.length > 0) {
    rows.push({ kind: "ad", key: adKey(ads[0]), slot: ads[0] });
  }
  return rows;
}
