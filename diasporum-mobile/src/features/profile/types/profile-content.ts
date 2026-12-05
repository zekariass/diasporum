/**
 * Profile tab model — which own-content collection each tab renders, plus the
 * union of row types the profile list can display.
 */

import type { ComponentProps } from "react";
import type { Ionicons } from "@expo/vector-icons";

import type { FeedItem, FeedReply } from "@/features/feed/types/feed-types";
import type { SellerProductRow } from "@/features/shop/types/shop-types";

export type ProfileTabKey = "posts" | "replies" | "listings";

export type IconName = ComponentProps<typeof Ionicons>["name"];

export interface ProfileTabDef {
  key: ProfileTabKey;
  label: string;
  icon: IconName;
  emptyTitle: string;
  emptyMessage: string;
  /** Existing creation flow, offered from the empty state. */
  createLabel?: string;
  createRoute?: string;
}

export const PROFILE_TABS: readonly ProfileTabDef[] = [
  {
    key: "posts",
    label: "Posts",
    icon: "create-outline",
    emptyTitle: "No posts yet",
    emptyMessage: "Posts you share with your communities appear here.",
    createLabel: "Create a post",
    createRoute: "/(app)/posts/create",
  },
  {
    key: "replies",
    label: "Replies",
    icon: "chatbubble-outline",
    emptyTitle: "No replies yet",
    emptyMessage: "Your comments on community posts appear here.",
  },
  {
    key: "listings",
    label: "Listings",
    icon: "pricetag-outline",
    emptyTitle: "No listings yet",
    emptyMessage: "Products you sell in Shop appear here.",
    createLabel: "Open Sell",
    createRoute: "/(app)/shop/seller",
  },
] as const;

/** A product from one of the member's shops. */
export interface ProfileListing {
  shopId: string;
  shopName: string;
  product: SellerProductRow;
}

/** Row union consumed by the profile list. */
export type ProfileRow =
  | { key: string; kind: "post"; post: FeedItem }
  | { key: string; kind: "reply"; reply: FeedReply }
  | { key: string; kind: "listing"; listing: ProfileListing };
