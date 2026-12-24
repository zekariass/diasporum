/**
 * FeedHeader — Home's top bar (concept "02 · Home"): the community's flag,
 * "Ethiopians in" over a large "UK ▾" (opens the community switcher), then
 * Search (Explore) and Notifications with an unread dot.
 *
 * HomeClocks is the line beneath it: the viewer's origin-country time beside
 * the time where they live ("Ethiopia 23:46 · United Kingdom 20:46").
 */
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { activeCommunityContext } from "@/core/session/community-capabilities";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { useSession } from "@/core/session/session-provider";
import { useActivity } from "@/features/notifications/hooks/use-activity";
import { CommunityAvatar } from "@/features/communities/components/community-avatar";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { haptic } from "@/shared/utils/haptics";
import { useActiveCommunityName } from "../hooks/use-active-community-name";
import { useCountry, useHomeCountry } from "../hooks/use-home-country";
import { useViewingAll } from "../hooks/use-viewing-all";
import { homeLocalTime } from "../utils/home-country";

/**
 * "Ethiopians in UK" → { lead: "Ethiopians in", place: "UK" }. Names without
 * an "… in …" shape keep the whole name as the place under "Viewing".
 */
export function splitCommunityName(name: string): { lead: string; place: string } {
  const match = /^(.*\S)\s+in\s+(\S.*)$/i.exec(name.trim());
  return match ? { lead: `${match[1]} in`, place: match[2] } : { lead: "Viewing", place: name };
}

export function FeedHeader() {
  const theme = useTheme();
  const router = useRouter();
  const { openCommunity } = useNavigationDrawers();
  const { notificationsUnread } = useActivity();
  const { session } = useSession();
  const viewingAll = useViewingAll();
  const activeName = useActiveCommunityName() ?? "Your community";
  const { lead, place } = viewingAll
    ? { lead: "Viewing", place: "All my communities" }
    : splitCommunityName(activeName);
  const origin = useCountry(activeCommunityContext(session?.access)?.originCountryId ?? null);
  const flag = viewingAll ? null : origin?.flagEmoji;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => {
          haptic.selection();
          openCommunity();
        }}
        style={({ pressed }) => [styles.switcher, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Switch community"
        accessibilityValue={{ text: viewingAll ? place : activeName }}
      >
        {viewingAll ? (
          <View style={[styles.mark, { backgroundColor: theme.brand }]}>
            <Ionicons name="layers-outline" size={20} color={theme.textOnBrand} />
          </View>
        ) : flag ? (
          <View style={[styles.mark, { backgroundColor: theme.surfaceRaised }]}>
            <ThemedText style={styles.flag}>{flag}</ThemedText>
          </View>
        ) : (
          <CommunityAvatar communityId={session?.activeCommunityId} name={activeName} size={44} />
        )}
        <View style={styles.copy}>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
            {lead}
          </ThemedText>
          <View style={styles.placeRow}>
            <ThemedText style={[TextStyles.title, styles.place]} numberOfLines={1}>
              {place}
            </ThemedText>
            <Ionicons name="chevron-down" size={18} color={theme.textPrimary} />
          </View>
        </View>
      </Pressable>

      <RoundIconButton
        variant="raised"
        icon="search"
        label="Search"
        onPress={() => router.push("/(app)/(tabs)/explore" as never)}
      />
      <RoundIconButton
        variant="raised"
        icon="notifications-outline"
        label={notificationsUnread > 0 ? `Notifications, ${notificationsUnread} unread` : "Notifications"}
        badge={notificationsUnread > 0}
        onPress={() => router.push("/(app)/notifications" as never)}
      />
    </View>
  );
}

/** Wall-clock "HH:MM" on this device (the viewer's local time). */
function deviceLocalTime(now: Date): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit" }).format(now);
  } catch {
    return `${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`;
  }
}

export function HomeClocks() {
  const theme = useTheme();
  const { session } = useSession();
  const home = useHomeCountry();
  const here = useCountry(session?.profile?.currentCountryId ?? null);
  // `now` lives in state and is swapped at each minute boundary — never call
  // `new Date()` in render: the React Compiler can memoize it and freeze the
  // clocks at mount.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setTimeout(() => setNow(new Date()), 60_000 - (now.getTime() % 60_000) + 50);
    return () => clearTimeout(id);
  }, [now]);

  if (!home) return null;
  const homeTime = homeLocalTime(home.iso2, now);
  if (homeTime == null) return null;
  const homeText = `${home.name} ${homeTime}`;
  // Same country (or one we can't name) — the second clock would add nothing.
  const localText =
    here && here.id !== home.id ? `${here.name} ${deviceLocalTime(now)}` : null;
  const label = localText
    ? `Time in ${home.name}: ${homeTime}. Time in ${here?.name}: ${deviceLocalTime(now)}`
    : `Time in ${home.name}: ${homeTime}`;

  return (
    <View style={styles.clocks} accessible accessibilityLabel={label} testID="home-clocks">
      <Ionicons name="time-outline" size={14} color={theme.textSecondary} />
      <ThemedText style={[TextStyles.caption, styles.clockText]} themeColor="textSecondary" numberOfLines={1}>
        {localText ? `${homeText} · ${localText}` : homeText}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.one,
  },
  switcher: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: Spacing.two + Spacing.one },
  mark: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  flag: { fontSize: 22, lineHeight: 28 },
  copy: { flex: 1, minWidth: 0 },
  placeRow: { flexDirection: "row", alignItems: "center", gap: Spacing.one },
  place: { flexShrink: 1 },
  clocks: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one + Spacing.half,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
  },
  clockText: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
});
