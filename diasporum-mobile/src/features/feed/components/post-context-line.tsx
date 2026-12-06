/**
 * PostContextLine — ONE quiet line above the identity line explaining why a
 * post is special. Replaces stacked type / target pills.
 * Spec: docs/design/social/SOCIAL_COMPONENT_GUIDELINES.md §3.
 *
 * Priority: announcement → help → foreign community → reach (author/mod only).
 * (Repost context is [Needs backend].)
 */
import React from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps } from "react";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { IconSize, SocialLayout, TextStyles } from "@/shared/theme/text-styles";
import type { FeedItem } from "../types/feed-types";
import { useCommunityName } from "../utils/community-names";

type IconName = ComponentProps<typeof Ionicons>["name"];

const HELP_STATUS: Record<string, string> = {
  PAUSED: "Paused",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
  EXPIRED: "Expired",
};

export interface ContextSpec {
  icon: IconName;
  text: string;
}

/** Pure selection logic (exported for tests). */
export function selectContext(
  item: Pick<
    FeedItem,
    "contentType" | "payload" | "targetMode" | "targetCommunityIds" | "communityId"
  >,
  opts: {
    communityName: string | null;
    showCommunity: boolean;
    canSeeReach: boolean;
  },
): ContextSpec | null {
  const category = item.payload?.categoryName as string | undefined;
  if (item.contentType === "ANNOUNCEMENT") {
    return {
      icon: "megaphone-outline",
      text: opts.communityName
        ? `Announcement · ${opts.communityName}`
        : "Announcement",
    };
  }
  if (item.contentType === "COMMUNITY_HELP") {
    const kind = item.payload?.helpKind === "OFFER" ? "Offering help" : "Asking for help";
    const status = HELP_STATUS[item.payload?.helpStatus ?? ""];
    return {
      icon: "hand-left-outline",
      text: [kind, category, status].filter(Boolean).join(" · "),
    };
  }
  if (item.contentType === "REEL") {
    return { icon: "film-outline", text: "Clip" };
  }
  if (opts.showCommunity && opts.communityName) {
    return { icon: "people-outline", text: `From ${opts.communityName}` };
  }
  if (opts.canSeeReach && item.targetMode !== "SINGLE_COMMUNITY") {
    const text =
      item.targetMode === "SELECTED_COMMUNITIES"
        ? `Shared to ${item.targetCommunityIds.length} communities`
        : item.targetMode === "ALL_SAME_ORIGIN"
          ? "Shared with all origin communities"
          : "Shared with all communities in this country";
    return { icon: "globe-outline", text };
  }
  return null;
}

export function PostContextLine({
  item,
  viewingCommunityId,
  canSeeReach,
}: {
  item: FeedItem;
  /** The community the surrounding screen is scoped to (null = mixed). */
  viewingCommunityId?: string | null;
  canSeeReach: boolean;
}) {
  const theme = useTheme();
  const showCommunity =
    viewingCommunityId !== undefined && item.communityId !== viewingCommunityId;
  const needsName =
    item.contentType === "ANNOUNCEMENT" || showCommunity;
  const communityName = useCommunityName(needsName ? item.communityId : null);
  const ctx = selectContext(item, { communityName, showCommunity, canSeeReach });
  if (!ctx) return null;
  return (
    <View style={styles.row} testID="post-context-line">
      <View style={styles.iconCol}>
        <Ionicons name={ctx.icon} size={IconSize.inline} color={theme.textSecondary} />
      </View>
      <ThemedText
        style={[TextStyles.secondary, styles.text]}
        themeColor="textSecondary"
        numberOfLines={1}
      >
        {ctx.text}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", marginBottom: 2 },
  // Icon sits in the avatar column, right-aligned.
  iconCol: {
    width: SocialLayout.avatarFeed,
    marginRight: SocialLayout.avatarGap,
    alignItems: "flex-end",
  },
  text: { flex: 1 },
});
