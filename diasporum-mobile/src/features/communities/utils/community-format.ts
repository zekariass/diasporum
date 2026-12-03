/**
 * Display helpers for community rows/badges.
 *
 * Seeded community slugs follow `{iso2}-diaspora-in-{iso2}` (origin →
 * destination), so the flag pair and "ET·GB" monogram can be derived without
 * extra API calls. Communities without the pattern fall back to a name
 * initial — nothing is invented when the data isn't there.
 */

import type { CommunityRef } from "../types/community-targeting.types";

const SLUG_PATTERN = /^([a-z]{2})-diaspora-in-([a-z]{2})$/i;

/** ISO-3166 alpha-2 → regional-indicator flag emoji (e.g. "de" → 🇩🇪). */
export function iso2ToFlagEmoji(iso2: string): string | null {
  if (!/^[a-z]{2}$/i.test(iso2)) return null;
  const upper = iso2.toUpperCase();
  return String.fromCodePoint(
    upper.charCodeAt(0) - 65 + 0x1f1e6,
    upper.charCodeAt(1) - 65 + 0x1f1e6,
  );
}

/** "[origin flag]→[destination flag]" when the slug encodes both countries. */
export function communityFlagPair(
  slug: string | null | undefined,
): string | null {
  const match = slug?.match(SLUG_PATTERN);
  if (!match) return null;
  const origin = iso2ToFlagEmoji(match[1]);
  const destination = iso2ToFlagEmoji(match[2]);
  if (!origin || !destination) return null;
  return `${origin}→${destination}`;
}

/** Badge text for a community avatar: "ET·GB" from the slug pattern, else the
 *  first letter of the name. */
export function communityBadgeText(
  slug: string | null | undefined,
  name: string | null | undefined,
): string {
  const match = slug?.match(SLUG_PATTERN);
  if (match) return `${match[1].toUpperCase()}·${match[2].toUpperCase()}`;
  return (name?.trim()[0] ?? "?").toUpperCase();
}

/** Secondary line for a community row: the description when the API provides
 *  one, otherwise a membership-access hint, otherwise the origin→destination
 *  ISO pair encoded in the slug. */
export function communitySubLabel(community: CommunityRef): string | null {
  if (community.description?.trim()) return community.description.trim();
  if (community.accessType != null) {
    return community.accessType === "DEFAULT"
      ? "Default community"
      : "Extended community";
  }
  const match = community.slug?.match(SLUG_PATTERN);
  if (match) {
    return `${match[1].toUpperCase()} → ${match[2].toUpperCase()}`;
  }
  return null;
}
