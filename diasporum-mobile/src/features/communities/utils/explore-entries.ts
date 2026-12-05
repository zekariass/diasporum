import type { ComponentProps } from "react";
import type { Ionicons } from "@expo/vector-icons";

import type { CommunityModuleKey } from "../types/community-types";

export interface ExploreEntry {
  key: string;
  label: string;
  blurb: string;
  icon: ComponentProps<typeof Ionicons>["name"];
  route: string;
  module: CommunityModuleKey;
}

/** Discover "Explore" cards; each is gated by its community module. */
export const EXPLORE_ENTRIES: readonly ExploreEntry[] = [
  { key: "events", label: "Events", blurb: "Meetups and tickets", icon: "calendar-outline", route: "/(app)/events", module: "EVENTS" },
  { key: "shop", label: "Shop", blurb: "Buy and sell locally", icon: "bag-handle-outline", route: "/(app)/shop", module: "SHOP_MARKETPLACE" },
  { key: "dating", label: "Dating", blurb: "Meet people nearby", icon: "heart-outline", route: "/(app)/matchmaking", module: "MATCHMAKING" },
  { key: "businesses", label: "Business Directory", blurb: "Find community businesses", icon: "storefront-outline", route: "/(app)/businesses", module: "BUSINESS_DIRECTORY" },
  { key: "people", label: "People", blurb: "Connect with members", icon: "people-outline", route: "/(app)/people", module: "PEOPLE" },
  { key: "clips", label: "Clips", blurb: "Short videos", icon: "film-outline", route: "/(app)/reels", module: "REELS" },
];
