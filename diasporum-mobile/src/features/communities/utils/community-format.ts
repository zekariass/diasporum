/**
 * Display helpers for community rows/badges.
 *
 * Seeded community slugs follow `{iso2}-diaspora-in-{iso2}` (origin →
 * destination), so the flag pair and "ET·GB" monogram can be derived without
 * extra API calls. Communities without the pattern fall back to a name
 * initial — nothing is invented when the data isn't there.
 */

import type { CommunityRef } from "../types/community-targeting.types";
import { compactCount } from "@/shared/utils/intl";
import type { CommunityOverview } from "../types/community-types";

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

/* ---- community cards, switcher sheet and community page ---- */

export function membersLabel(count: number): string {
  if (count === 0) return "No members yet";
  if (count === 1) return "1 member";
  return `${count < 1000 ? count : compactCount(count)} members`;
}

/** "Eritrea → Germany" */
export function routeLabel(o: Pick<CommunityOverview, "origin" | "destination">): string | null {
  if (!o.origin || !o.destination) return null;
  return `${o.origin.name} → ${o.destination.name}`;
}

export function summaryLine(o: CommunityOverview): string {
  return [membersLabel(o.memberCount), routeLabel(o)].filter(Boolean).join(" · ");
}

/** "Hana and 4 others you follow"; null when the viewer follows nobody there. */
export function followedLabel(o: CommunityOverview): string | null {
  const first = o.followedPreview[0];
  if (!first || o.followedCount === 0) return null;
  const name = first.displayName?.trim().split(/\s+/)[0] || first.username || "Someone";
  const others = o.followedCount - 1;
  if (others <= 0) return `${name} is here, and you follow them`;
  return `${name} and ${others} ${others === 1 ? "other" : "others"} you follow`;
}
