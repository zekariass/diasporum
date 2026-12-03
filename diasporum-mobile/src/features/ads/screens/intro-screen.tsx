/** First-time Ad Manager introduction using the existing signed-in session. */

import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { AdsShell } from "../components/ads-ui";

const POINTS = [
  "Create advertising campaigns and promote posts, listings, products or your business.",
  "Choose diaspora communities, countries and interests using real targeting options.",
  "Set campaign budgets, schedules and placements.",
  "Monitor impressions, clicks, spend and creative approval in one place.",
];

export default function AdsIntroScreen() {
  const router = useRouter();
  const theme = useTheme();
  // Opening the introduction counts as seeing it: the back action must never
  // trap a user in a redirect loop. Actions only navigate from here.
  useEffect(() => {
    void AsyncStorage.setItem("ads-manager-intro-seen", "1").catch(() => {});
  }, []);
  const finish = (target: "/(app)/ads" | "/(app)/ads/campaigns/new") => {
    void AsyncStorage.setItem("ads-manager-intro-seen", "1").catch(() => {});
    router.replace(target as never);
  };
  return (
    <AdsShell title="Ad Manager">
      <View style={[styles.hero, { backgroundColor: theme.primarySurface, borderColor: theme.border }]}
      >
        <View style={styles.artwork}>
          <View style={[styles.blob, styles.blobOne, { backgroundColor: theme.primarySurface }]} />
          <View style={[styles.blob, styles.blobTwo, { backgroundColor: theme.primarySurface }]} />
          <View style={[styles.iconDisc, { backgroundColor: theme.primary }]}>
            <Ionicons name="megaphone" size={54} color={theme.onPrimary} />
          </View>
        </View>
        <ThemedText style={TextStyles.title}>Reach the right diaspora audience</ThemedText>
        <ThemedText style={TextStyles.body} themeColor="textSecondary">
          Create, manage and monitor campaigns without leaving Diasporum. You are already signed in — no separate advertising account is needed.
        </ThemedText>
      </View>
      <View style={styles.points}>
        {POINTS.map((point) => (
          <View key={point} style={styles.pointRow}>
            <View style={[styles.dot, { backgroundColor: theme.primary }]} />
            <ThemedText style={[TextStyles.body, styles.flex]}>{point}</ThemedText>
          </View>
        ))}
      </View>
      <PrimaryButton label="Get started" onPress={() => finish("/(app)/ads")} />
      <PrimaryButton label="Create a campaign" variant="secondary" onPress={() => finish("/(app)/ads/campaigns/new")} />
    </AdsShell>
  );
}

const styles = StyleSheet.create({
  hero: { borderWidth: StyleSheet.hairlineWidth, borderRadius: BorderRadius.xl, padding: Spacing.three, gap: Spacing.two, overflow: "hidden" },
  artwork: { height: 170, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  blob: { position: "absolute", borderRadius: 999, opacity: 0.75 },
  blobOne: { width: 240, height: 240, top: -80, left: -60 },
  blobTwo: { width: 180, height: 180, right: -50, bottom: -80 },
  iconDisc: {
    width: 108,
    height: 108,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "-8deg" }],
  },
  points: { gap: Spacing.three - 4 },
  pointRow: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 7 },
  flex: { flex: 1 },
});
