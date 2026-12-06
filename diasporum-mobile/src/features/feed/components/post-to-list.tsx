/**
 * "Post to" rows: the author's communities, then (optionally) the two ways to
 * reach everyone. The home community is free to post in; every other one is
 * marked Premium. Polls live in one community, so `single` makes it a choice.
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

export function PostToCheck({ checked, round }: { checked: boolean; round?: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.box,
        round && styles.radio,
        { borderColor: checked ? theme.brand : theme.borderDefault, backgroundColor: checked ? theme.brand : "transparent" },
      ]}
    >
      {checked ? <Ionicons name="checkmark" size={15} color={theme.textOnBrand} /> : null}
    </View>
  );
}

export function PostToList({ targets, selected, single, disabled, onToggle }: Props) {
  const theme = useTheme();
  return (
    <View>
      {targets.map((t) => {
        const checked = selected.includes(t.id);
        const members = t.memberCount != null ? membersLabel(t.memberCount) : "Joined";
        const sub = t.isDefault ? "Your home · free to post" : `Premium · ${members}`;
        return (
          <Pressable
            key={t.id}
            onPress={() => onToggle(t.id)}
            disabled={disabled}
            accessibilityRole={single ? "radio" : "checkbox"}
            accessibilityLabel={t.name}
            accessibilityState={{ checked, disabled: !!disabled }}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.surface }]}
          >
            <CommunityAvatar communityId={t.id} name={t.name} size={40} shape="rounded" />
            <View style={styles.copy}>
              <ThemedText style={TextStyles.name} numberOfLines={2}>
                {t.name}
              </ThemedText>
              <View style={styles.subRow}>
                {t.isDefault ? null : <Ionicons name="diamond-outline" size={12} color={theme.premium} />}
                <ThemedText
                  style={[TextStyles.caption, styles.sub, !t.isDefault && { color: theme.premium }]}
                  themeColor={t.isDefault ? "textSecondary" : undefined}
                  numberOfLines={2}
                >
                  {sub}
                </ThemedText>
              </View>
            </View>
            <PostToCheck checked={checked} round={single} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    minHeight: 64,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm,
    borderRadius: BorderRadius.lg,
  },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  subRow: { flexDirection: "row", alignItems: "center", gap: Space.xs },
  sub: { flexShrink: 1 },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  radio: { borderRadius: 12 },
});
