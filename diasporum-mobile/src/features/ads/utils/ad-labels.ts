/**
 * Display labels and icons for ad placements and promotable source types.
 * Unknown codes fall back to a readable form so new backend values still
 * render sensibly.
 */

import type { Ionicons } from "@expo/vector-icons";
import type React from "react";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const PLACEMENT_LABELS: Record<string, string> = {
  FEED_NATIVE: "Feed",
  FEED_BANNER: "Feed banner",
  MARKETPLACE_NATIVE: "Shop",
  EVENTS_NATIVE: "Events",
};

const PLACEMENT_ICONS: Record<string, IconName> = {
  FEED_NATIVE: "newspaper-outline",
  FEED_BANNER: "albums-outline",
  MARKETPLACE_NATIVE: "bag-handle-outline",
  EVENTS_NATIVE: "calendar-outline",
};

const SOURCE_ICONS: Record<string, IconName> = {
  BUSINESS_PROFILE: "storefront-outline",
  SHOP_PRODUCT: "bag-handle-outline",
  EVENT: "calendar-outline",
  FEED_POST: "newspaper-outline",
};

/** "SOME_CODE_NATIVE" → "Some code native". */
function humanize(code: string): string {
  const words = code.toLowerCase().split("_").filter(Boolean).join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function placementLabel(code: string): string {
  return PLACEMENT_LABELS[code] ?? humanize(code.replace(/_NATIVE$/, ""));
}

export function placementIcon(code: string): IconName {
  return PLACEMENT_ICONS[code] ?? "grid-outline";
}

export function sourceIcon(type: string | null | undefined): IconName {
  return (type && SOURCE_ICONS[type]) || "pricetag-outline";
}

/** Plain-language label for how a campaign is charged — no industry jargon. */
export function chargeModelLabel(chargeModel: string): string {
  switch (chargeModel) {
    case "FLAT":
      return "Fixed price per day";
    case "CPM":
      return "Per 1,000 views";
    case "CPC":
      return "Per click";
    default:
      return humanize(chargeModel);
  }
}

/** Short status explanation for non-technical advertisers. */
export function campaignStatusLabel(status: string): string {
  switch (status) {
    case "DRAFT":
      return "Draft — not yet submitted";
    case "PENDING_REVIEW":
      return "Waiting for review";
    case "REJECTED":
      return "Needs changes";
    case "PENDING_PAYMENT":
      return "Waiting for payment";
    case "ACTIVE":
      return "Live";
    case "PAUSED":
      return "Paused";
    case "BUDGET_EXHAUSTED":
      return "Budget used up";
    case "COMPLETED":
      return "Finished";
    case "CANCELLED":
      return "Cancelled";
    default:
      return humanize(status);
  }
}
