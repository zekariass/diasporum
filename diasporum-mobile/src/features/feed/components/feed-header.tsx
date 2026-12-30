/**
 * FeedHeader — Home's top bar: the community's flag, "Ethiopians in UK ▾"
 * (opens the community switcher) over the time in the viewer's origin country,
 * then Search and Notifications with an unread dot. The local time
 * is left to the phone's own status bar.
 */
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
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

export function FeedHeader() {
  const theme = useTheme();
  const router = useRouter();
  const { openCommunity } = useNavigationDrawers();
  const { notificationsUnread } = useActivity();
  const { session } = useSession();
  const viewingAll = useViewingAll();
  const activeName = useActiveCommunityName() ?? t("home.yourCommunity");
  const name = viewingAll ? t("home.allCommunities") : activeName;
  const clock = useHomeClock();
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
        accessibilityLabel={t("home.switchCommunity")}
        accessibilityValue={{
          text: clock ? t("home.clockValue", { name, country: clock.country, time: clock.time }) : name,
        }}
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
          <View style={styles.nameRow}>
            <ThemedText
              style={[TextStyles.headline, styles.name]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {name}
            </ThemedText>
            <Ionicons name="chevron-down" size={16} color={theme.textPrimary} />
          </View>
          {clock ? (
            <View style={styles.clock} testID="home-clock">
              <Ionicons name="time-outline" size={14} color={theme.textSecondary} />
              <ThemedText style={[TextStyles.caption, styles.clockText]} themeColor="textSecondary" numberOfLines={1}>
                {`${clock.country} ${clock.time}`}
              </ThemedText>
            </View>
          ) : null}
        </View>
      </Pressable>

      <RoundIconButton
        variant="raised"
        icon="search"
        label={t("common.search")}
        onPress={() => router.push("/(app)/search" as never)}
      />
      <RoundIconButton
        variant="raised"
        icon="notifications-outline"
        label={
          notificationsUnread > 0
            ? t("home.notificationsUnread", { count: notificationsUnread })
            : t("home.notifications")
        }
        badge={notificationsUnread > 0}
        onPress={() => router.push("/(app)/notifications" as never)}
      />
    </View>
  );
}

/**
 * The time in the viewer's origin country; null when it is unknown or they
 * live there, where it would repeat the phone's clock.
 */
function useHomeClock(): { country: string; time: string } | null {
  const { session } = useSession();
  const home = useHomeCountry();
  const hereId = session?.profile?.currentCountryId ?? null;
  // `now` lives in state and is swapped at each minute boundary — never call
  // `new Date()` in render: the React Compiler can memoize it and freeze the
  // clock at mount.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setTimeout(() => setNow(new Date()), 60_000 - (now.getTime() % 60_000) + 50);
    return () => clearTimeout(id);
  }, [now]);

  if (!home || home.id === hereId) return null;
  const time = homeLocalTime(home.iso2, now);
  return time == null ? null : { country: home.name, time };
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
  nameRow: { flexDirection: "row", alignItems: "center", gap: Spacing.one },
  name: { flexShrink: 1 },
  clock: { flexDirection: "row", alignItems: "center", gap: Spacing.one },
  clockText: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
});
