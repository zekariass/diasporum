/** Profile "Communities" section: the member's communities with a Default / Joined badge. */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import type { ThemeTokens } from "@/constants/theme";
import type { CommunityAccessContext } from "@/features/communities/types/community-types";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

const ACCENTS = ["SpareBag", "Events", "Jobs", "Services", "Shop", "Polls"] as const;

function initials(name: string): string {
  const caps = name.split(/\s+/).filter((w) => /^[A-Z]/.test(w));
  const words = caps.length >= 2 ? caps : name.split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
}

interface Props {
  communities: readonly CommunityAccessContext[];
  onDiscover: () => void;
}

export function ProfileCommunities({ communities, onDiscover }: Props) {
  const theme = useTheme();
  if (communities.length === 0) return null;
  return (
    <View testID="profile-communities" style={styles.root}>
      <View style={styles.head}>
        <ThemedText style={TextStyles.headline}>Communities</ThemedText>
        <Pressable onPress={onDiscover} accessibilityRole="button" hitSlop={8}>
          <ThemedText style={[TextStyles.labelSmall, { color: theme.textBrand }]}>Discover</ThemedText>
        </Pressable>
      </View>
      {communities.map((c, index) => {
        const key = ACCENTS[index % ACCENTS.length];
        const fg = theme[`category${key}` as keyof ThemeTokens] as string;
        const bg = theme[`category${key}Subtle` as keyof ThemeTokens] as string;
        const isDefault = c.accessType === "DEFAULT";
        return (
          <View key={c.communityId} style={styles.row}>
            <View style={[styles.avatar, { backgroundColor: bg }]}>
              <ThemedText style={[TextStyles.name, { color: fg }]}>{initials(c.communityName)}</ThemedText>
            </View>
            <ThemedText style={[TextStyles.name, styles.name]} numberOfLines={1}>
              {c.communityName}
            </ThemedText>
            <View style={[styles.badge, { backgroundColor: isDefault ? theme.brandSubtle : theme.selected }]}>
              <ThemedText
                style={[TextStyles.badge, { color: isDefault ? theme.textOnBrandSubtle : theme.textSecondary }]}
              >
                {isDefault ? "Default" : "Joined"}
              </ThemedText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { paddingHorizontal: Space.lg, paddingTop: Space.xl, gap: Space.md },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  row: { flexDirection: "row", alignItems: "center", gap: Space.md },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { flex: 1 },
  badge: { borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 4 },
});
