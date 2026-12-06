/** Profile "Communities" section: the member's communities with size and a Default / Joined pill. */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import type { CommunityAccessContext } from "@/features/communities/types/community-types";
import { membersLabel } from "@/features/communities/utils/community-format";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { CommunityAvatar } from "@/features/communities/components/community-avatar";

interface Props {
  communities: readonly CommunityAccessContext[];
  /** Member totals by community id; a row simply omits an unknown one. */
  memberCounts?: Readonly<Record<string, number>>;
  onOpen: (communityId: string) => void;
  onDiscover: () => void;
}

export function ProfileCommunities({ communities, memberCounts = {}, onOpen, onDiscover }: Props) {
  const theme = useTheme();
  if (communities.length === 0) return null;
  return (
    <View testID="profile-communities">
      <View style={styles.head}>
        <ThemedText style={TextStyles.headline} accessibilityRole="header">Communities</ThemedText>
        <Pressable onPress={onDiscover} accessibilityRole="button" hitSlop={8}>
          <ThemedText style={[TextStyles.labelSmall, { color: theme.textBrand }]}>Discover</ThemedText>
        </Pressable>
      </View>
      {communities.map((c) => {
        const isDefault = c.accessType === "DEFAULT";
        const count = memberCounts[c.communityId];
        return (
          <Pressable
            key={c.communityId}
            onPress={() => onOpen(c.communityId)}
            accessibilityRole="button"
            accessibilityLabel={`${c.communityName}, ${isDefault ? "home community" : "joined"}`}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <CommunityAvatar communityId={c.communityId} name={c.communityName} size={40} shape="rounded" />
            <View style={styles.copy}>
              <ThemedText style={TextStyles.name} numberOfLines={1}>{c.communityName}</ThemedText>
              {count === undefined ? null : (
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">{membersLabel(count)}</ThemedText>
              )}
            </View>
            <View style={[styles.pill, { backgroundColor: isDefault ? theme.brandSubtle : theme.backgroundSelected }]}>
              {isDefault ? <View style={[styles.dot, { backgroundColor: theme.brand }]} /> : null}
              <ThemedText
                style={[TextStyles.tabLabel, { color: isDefault ? theme.textOnBrandSubtle : theme.textSecondary }]}
              >
                {isDefault ? "Home" : "Joined"}
              </ThemedText>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Space.lg,
    paddingTop: 20,
    paddingBottom: Space.sm,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm,
  },
  copy: { flex: 1, gap: 2 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Space.sm,
    paddingVertical: 2,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  pressed: { opacity: 0.6 },
});
