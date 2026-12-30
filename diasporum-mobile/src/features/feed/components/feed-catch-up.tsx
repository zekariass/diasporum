/**
 * Home's catch-up aids (FEATURE_FLAGS.feedCatchUp): the floating
 * "↑ N new posts" pill and the "You're all caught up" divider.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";
import { Elevation, Spacing } from "@/shared/theme/spacing";
import { SocialLayout, TextStyles } from "@/shared/theme/text-styles";

import { Avatar } from "@/shared/components/social/avatar";

import type { FeedItem } from "../types/feed-types";

/** The peek reads one page, so a full page means "at least this many". */
const PAGE_SIZE = 20;

export function NewPostsPill({ posts, onPress }: { posts: readonly FeedItem[]; onPress: () => void }) {
  const theme = useTheme();
  if (posts.length === 0) return null;
  const count = posts.length;
  const label =
    count >= PAGE_SIZE
      ? t("feed.newPostsMany", { count: `${PAGE_SIZE}+` })
      : count === 1
        ? t("feed.newPostsOne")
        : t("feed.newPostsMany", { count: String(count) });
  // Up to three different authors, newest first.
  const authors = posts
    .map((p) => p.author)
    .filter((a, i, all): a is NonNullable<typeof a> => a != null && all.findIndex((b) => b?.id === a.id) === i)
    .slice(0, 3);
  return (
    <View style={styles.pillWrap} pointerEvents="box-none">
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t("feed.newPostsHint")}
        style={({ pressed }) => [
          styles.pill,
          Elevation[2],
          { backgroundColor: theme.brand },
          pressed && styles.pressed,
        ]}
      >
        {authors.length > 0 ? (
          <View style={styles.faces}>
            {authors.map((a, i) => (
              <View
                key={a.id}
                style={[styles.face, { borderColor: theme.brand }, i > 0 && styles.faceOverlap]}
              >
                <Avatar name={a.displayName ?? a.username} mediaId={a.avatarMediaId} userId={a.id} size={22} />
              </View>
            ))}
          </View>
        ) : null}
        <Ionicons name="arrow-up" size={16} color={theme.textOnBrand} />
        <ThemedText style={[styles.pillText, { color: theme.textOnBrand }]} numberOfLines={1}>
          {label}
        </ThemedText>
      </Pressable>
    </View>
  );
}

export function CaughtUpDivider() {
  const theme = useTheme();
  return (
    <View
      style={[styles.divider, { borderBottomColor: theme.borderSubtle }]}
      accessible
      accessibilityLabel={`${t("feed.caughtUp")}. ${t("feed.caughtUpBody")}`}
    >
      <View style={[styles.check, { backgroundColor: theme.brandSubtle }]}>
        <Ionicons name="checkmark" size={20} color={theme.brand} />
      </View>
      <ThemedText style={TextStyles.name}>{t("feed.caughtUp")}</ThemedText>
      <ThemedText style={[TextStyles.caption, styles.dividerBody]} themeColor="textSecondary">
        {t("feed.caughtUpBody")}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  pillWrap: {
    position: "absolute",
    top: Spacing.three,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: 40,
    paddingLeft: Spacing.two + 2,
    paddingRight: Spacing.three,
    borderRadius: 999,
    maxWidth: "80%",
  },
  pressed: { opacity: 0.85 },
  faces: { flexDirection: "row" },
  face: { borderWidth: 2, borderRadius: 999 },
  faceOverlap: { marginLeft: -8 },
  pillText: { fontSize: 14, fontWeight: "700", flexShrink: 1 },
  divider: {
    alignItems: "center",
    gap: Spacing.one + 2,
    paddingHorizontal: SocialLayout.gutter + Spacing.three,
    paddingVertical: Spacing.four,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  check: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  dividerBody: { textAlign: "center" },
});
