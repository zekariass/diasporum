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
  JOBS_NATIVE: "Jobs",
  PROPERTY_NATIVE: "Property",
  VEHICLE_NATIVE: "Vehicles",
  SPARE_BAG_NATIVE: "Spare bag",
  SERVICE_NATIVE: "Services",
};

const PLACEMENT_ICONS: Record<string, IconName> = {
  FEED_NATIVE: "newspaper-outline",
  FEED_BANNER: "albums-outline",
  MARKETPLACE_NATIVE: "bag-handle-outline",
  EVENTS_NATIVE: "calendar-outline",
  JOBS_NATIVE: "briefcase-outline",
  PROPERTY_NATIVE: "home-outline",
  VEHICLE_NATIVE: "car-outline",
  SPARE_BAG_NATIVE: "airplane-outline",
  SERVICE_NATIVE: "construct-outline",
};

const SOURCE_ICONS: Record<string, IconName> = {
  PROPERTY_LISTING: "home-outline",
  VEHICLE_LISTING: "car-outline",
  JOB_LISTING: "briefcase-outline",
  BUSINESS_PROFILE: "storefront-outline",
  SHOP_PRODUCT: "bag-handle-outline",
  SERVICE_LISTING: "construct-outline",
  EVENT: "calendar-outline",
  SPARE_BAG_SENDER_REQUEST: "cube-outline",
  SPARE_BAG_TRAVELLER_JOURNEY: "airplane-outline",
  FEED_POST: "newspaper-outline",
};

/** "SPARE_BAG_NATIVE" → "Spare bag native". */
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
