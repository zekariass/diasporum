/**
 * Profile feature-tab model — which own-content collection each tab renders,
 * plus the union of row types the profile FlatList can display.
 * Tabs only exist for features with a real "my content" API.
 */

import type { ComponentProps } from "react";
import type { Ionicons } from "@expo/vector-icons";

import type { FeedItem } from "@/features/feed/types/feed-types";
import type { EventItem } from "@/features/events/types/event-types";

export type ProfileTabKey =
  | "posts"
  | "media"
  | "polls"
  | "events";

export type IconName = ComponentProps<typeof Ionicons>["name"];

export interface ProfileTabDef {
  key: ProfileTabKey;
  label: string;
  icon: IconName;
  /** Content section header. */
  sectionTitle: string;
  /** Existing "manage all" screen for this feature, when one exists. */
  seeAllRoute?: string;
  emptyTitle: string;
  emptyMessage: string;
  /** Existing creation flow, surfaced only when it already exists. */
  createLabel?: string;
  createRoute?: string;
}

export const PROFILE_TABS: readonly ProfileTabDef[] = [
  {
    key: "posts",
    label: "Posts",
    icon: "create-outline",
    sectionTitle: "My Posts",
    emptyTitle: "No posts yet",
    emptyMessage: "Posts you share with your communities appear here.",
    createLabel: "Create a post",
    createRoute: "/(app)/posts/create",
  },
  {
    key: "media",
    label: "Media",
    icon: "images-outline",
    sectionTitle: "My Media",
    emptyTitle: "No media yet",
    emptyMessage: "Photos and videos from your posts appear here.",
    createLabel: "Create a post",
    createRoute: "/(app)/posts/create",
  },
  {
    key: "polls",
    label: "Polls",
    icon: "stats-chart-outline",
    sectionTitle: "My Polls",
    emptyTitle: "No polls yet",
    emptyMessage: "You haven't created any polls yet.",
    createLabel: "Create a poll",
    createRoute: "/(app)/posts/create?categoryCode=POLL",
  },
  {
    key: "events",
    label: "Events",
    icon: "calendar-outline",
    sectionTitle: "My Events",
    seeAllRoute: "/(app)/events/my",
    emptyTitle: "No events yet",
    emptyMessage: "Events you create or manage appear here.",
    createLabel: "Create an event",
    createRoute: "/(app)/events/create",
  },
] as const;

/** Row union consumed by the profile FlatList. */
export type ProfileRow =
  | { key: string; kind: "post"; post: FeedItem }
  | { key: string; kind: "media"; post: FeedItem; mediaId: string }
  | { key: string; kind: "event"; item: EventItem };
