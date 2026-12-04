/**
 * FeedHeader — compact brand bar. Left: hamburger for the feature drawer.
 * Right: notifications (live unread badge) + community switching
 * (opens the right-side drawer). Center: a greeting in the user's
 * origin-country language ("Selam, Abebe") — the wordmark is the fallback
 * when no name/language is available.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { useActivity } from "@/features/notifications/hooks/use-activity";
import { CountBadge } from "@/shared/components/screen-states";
import { useSession } from "@/core/session/session-provider";
import { useHomeCountry } from "../hooks/use-home-country";
import { greetingForCountry } from "../utils/home-country";

export function FeedHeader() {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const router = useRouter();
  const { openLeft, openCommunity } = useNavigationDrawers();
  const { notificationsUnread } = useActivity();
  const { session } = useSession();
  const homeCountry = useHomeCountry();

  const firstName = session?.profile?.displayName?.trim().split(/\s+/)[0] || null;
  const greeting = greetingForCountry(homeCountry?.iso2) ?? "Hello";
  const greetingLabel =
    firstName != null ? `${greeting}, ${firstName}` : greeting;

  return (
    <View style={[styles.row, { borderBottomColor: theme.border }]}>
      <Pressable
        onPress={openLeft}
        hitSlop={10}
        style={({ pressed }) => [styles.side, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Open navigation menu"
      >
        <Ionicons name="menu-outline" size={26} color={theme.text} />
      </Pressable>

      <View
        style={styles.brand}
        accessibilityRole="header"
        accessibilityLabel={firstName ? greetingLabel : "Diasporum"}
      >
        <View
          style={[styles.logoBadge, { backgroundColor: theme.brand }]}
        >
          <ThemedText style={styles.logoLetter}>D</ThemedText>
        </View>
        {firstName != null ? (
          <ThemedText style={styles.greeting} numberOfLines={1}>
            {greetingLabel}
          </ThemedText>
        ) : (
          <ThemedText style={styles.wordmark}>diasporum</ThemedText>
        )}
      </View>

      <View style={styles.actions}>
        <Pressable
          onPress={() => router.push("/(app)/notifications" as never)}
          hitSlop={10}
          style={({ pressed }) => [styles.side, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={
            notificationsUnread > 0
              ? `Notifications, ${notificationsUnread} unread`
              : "Notifications"
          }
        >
          <Ionicons name="notifications-outline" size={24} color={theme.text} />
          <CountBadge count={notificationsUnread} style={styles.badge} testID="notifications-badge" />
        </Pressable>
        <Pressable
          onPress={openCommunity}
          hitSlop={10}
          style={({ pressed }) => [styles.side, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Switch community"
        >
          <Ionicons name="swap-horizontal-outline" size={24} color={theme.text} />
        </Pressable>
      </View>
    </View>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.two,
    height: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  side: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.5 },
  badge: { position: "absolute", top: 0, right: -2 },
  actions: {
    flexDirection: "row",
    alignItems: "center",
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    flexShrink: 1,
  },
  logoBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  logoLetter: {
    fontSize: 16,
    fontWeight: "800",
    color: theme.textOnBrand,
    lineHeight: 20,
  },
  wordmark: {
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: -0.9,
    lineHeight: 29,
  },
  greeting: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: -0.4,
    lineHeight: 23,
  },
});
