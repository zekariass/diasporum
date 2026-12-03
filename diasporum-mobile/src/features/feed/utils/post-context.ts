/**
 * PostContextLine selection — at most ONE quiet line above the identity line,
 * chosen by priority (docs/design/social/SOCIAL_COMPONENT_GUIDELINES.md §3):
 *
 *   1. Reposted               [Needs backend — never produced here]
 *   2. Announcement · {community}
 *   3. Asking/Offering help · {category} (· {status} when not OPEN)
 *   4. In {community}         when the post's community ≠ the one being viewed
 *   5. Shared to … reach      only for the author or a moderator
 *
 * Replaces the stacked type + target pill badges.
 */
import type { ComponentProps } from "react";
import type { Ionicons } from "@expo/vector-icons";

import { FeedStrings } from "../strings";
import type { FeedItem } from "../types/feed-types";

export interface PostContext {
  icon: ComponentProps<typeof Ionicons>["name"];
  text: string;
}

export interface PostContextOptions {
  /** Community the viewer is looking at; null = not community-scoped (e.g. Following). */
  viewingCommunityId: string | null;
  /** communityId → display name (from session access / memberships). */
  communityName: (id: string) => string | null;
  /** Viewer is the author or a moderator of the post's community. */
  canSeeReach: boolean;
}

const S = FeedStrings.context;

export function postContext(
  item: FeedItem,
  { viewingCommunityId, communityName, canSeeReach }: PostContextOptions,
): PostContext | null {
  const ownCommunity = communityName(item.communityId);

  if (item.contentType === "ANNOUNCEMENT") {
    return {
      icon: "megaphone-outline",
      text: ownCommunity ? `${S.announcement} · ${ownCommunity}` : S.announcement,
    };
  }

  if (item.contentType === "COMMUNITY_HELP") {
    const kind = item.payload?.helpKind === "OFFER" ? S.offeringHelp : S.askingHelp;
    const category = item.payload?.categoryName as string | undefined;
    const status = item.payload?.helpStatus as string | undefined;
    const statusLabel =
      status && status !== "OPEN" ? FeedStrings.helpStatus[status] : undefined;
    return {
      icon: "hand-left-outline",
      text: [kind, category, statusLabel].filter(Boolean).join(" · "),
    };
  }

  if (
    item.communityId &&
    item.communityId !== viewingCommunityId &&
    ownCommunity
  ) {
    return { icon: "people-outline", text: S.inCommunity(ownCommunity) };
  }

  if (canSeeReach && item.targetMode !== "SINGLE_COMMUNITY") {
    const text =
      item.targetMode === "SELECTED_COMMUNITIES"
        ? S.sharedTo(Math.max(item.targetCommunityIds.length, 2))
        : item.targetMode === "ALL_SAME_ORIGIN"
          ? S.sharedOrigin
          : S.sharedCountry;
    return { icon: "globe-outline", text };
  }

  return null;
}
