/**
 * "Post to" (Figma "Create Post"): the author's communities as a checklist.
 * The home community is free to post in; every other one is marked Premium.
 * Polls live in one community, so `single` turns the boxes into a choice.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ThemedText } from "@/components/themed-text";
import { membersLabel } from "@/features/communities/utils/community-format";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { CommunityAvatar } from "@/features/communities/components/community-avatar";

export interface PostTarget {
  id: string;
  name: string;
  isDefault: boolean;
  memberCount?: number | null;
}

interface Props {
  targets: PostTarget[];
  selected: string[];
  single?: boolean;
  disabled?: boolean;
  onToggle: (id: string) => void;
}

export function PostToList({ targets, selected, single, disabled, onToggle }: Props) {
  const theme = useTheme();
  return (
    <View style={[styles.list, { borderColor: theme.border }]}>
      {targets.map((t, index) => {
        const checked = selected.includes(t.id);
        const sub = t.isDefault
          ? "Your home · free to post"
          : ["Joined", t.memberCount != null ? membersLabel(t.memberCount) : null].filter(Boolean).join(" · ");
        return (
          <Pressable
            key={t.id}
            onPress={() => onToggle(t.id)}
            disabled={disabled}
            accessibilityRole={single ? "radio" : "checkbox"}
            accessibilityLabel={t.name}
            accessibilityState={{ checked, disabled: !!disabled }}
            style={[styles.row, index > 0 && { borderTopWidth: 1, borderTopColor: theme.divider }]}
          >
            <CommunityAvatar communityId={t.id} name={t.name} size={32} shape="rounded" />
            <View style={styles.copy}>
              <ThemedText style={TextStyles.name} numberOfLines={2}>
                {t.name}
              </ThemedText>
              <View style={styles.subRow}>
                {t.isDefault ? null : (
                  <View style={[styles.premium, { backgroundColor: theme.premiumSubtle }]}>
                    <Ionicons name="diamond-outline" size={11} color={theme.premium} />
                    <ThemedText style={[TextStyles.badge, { color: theme.premium }]}>Premium</ThemedText>
                  </View>
                )}
                <ThemedText style={[TextStyles.caption, styles.sub]} themeColor="textSecondary" numberOfLines={2}>
                  {sub}
                </ThemedText>
              </View>
            </View>
            <View
              style={[
                styles.box,
                single && styles.radio,
                { borderColor: checked ? theme.brand : theme.border, backgroundColor: checked ? theme.brand : "transparent" },
              ]}
            >
              {checked ? <Ionicons name="checkmark" size={14} color={theme.textOnBrand} /> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { borderWidth: 1, borderRadius: BorderRadius.md, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: Space.md, paddingHorizontal: Space.md, paddingVertical: Space.sm },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  subRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: Space.sm },
  sub: { flexShrink: 1 },
  premium: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: Space.sm,
    paddingVertical: 1,
    borderRadius: BorderRadius.full,
  },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  radio: { borderRadius: 11 },
});
