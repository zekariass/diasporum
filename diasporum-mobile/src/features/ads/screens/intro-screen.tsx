/**
 * AdsIntroScreen — first-time introduction to the advertising & boost system.
 * Redesigned to sell the value: "reach diaspora audiences beyond your community"
 * with three clear use cases and a friendly, non-marketer tone.
 */

import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { Fonts } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { AdsShell } from "../components/ads-ui";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

interface UseCase {
  icon: IconName;
  title: string;
  body: string;
}

const USE_CASES: UseCase[] = [
  {
    icon: "rocket-outline",
    title: "Boost a post",
    body: "Make any of your posts reach more people — in your community or beyond.",
  },
  {
    icon: "globe-outline",
    title: "Reach other communities",
    body: "Show your business, event or product to Ethiopians in Germany, Eritreans in the UK — wherever your audience is.",
  },
  {
    icon: "bar-chart-outline",
    title: "See what's working",
    body: "Track how many people see, tap and engage with your promoted content.",
  },
];

const HOW_STEPS = [
  "Pick a post or create an ad",
  "Choose who sees it and set a budget",
  "Submit — it goes live once approved",
];

export default function AdsIntroScreen() {
  const router = useRouter();
  const theme = useTheme();

  useEffect(() => {
    void AsyncStorage.setItem("ads-manager-intro-seen", "1").catch(() => {});
  }, []);

  const finish = (target: "/(app)/ads" | "/(app)/ads/campaigns/new") => {
    void AsyncStorage.setItem("ads-manager-intro-seen", "1").catch(() => {});
    router.replace(target as never);
  };

  return (
    <AdsShell title="Promote">
      {/* Hero */}
      <View
        style={[
          styles.hero,
          { backgroundColor: theme.brandSubtle, borderColor: theme.borderDefault },
        ]}
      >
        <View style={styles.artwork}>
          <View style={[styles.blob, styles.blobLeft, { backgroundColor: theme.brand, opacity: 0.08 }]} />
          <View style={[styles.blob, styles.blobRight, { backgroundColor: theme.brand, opacity: 0.06 }]} />
          <View style={[styles.iconDisc, { backgroundColor: theme.brand }]}>
            <Ionicons name="rocket" size={48} color={theme.textOnBrand} />
          </View>
        </View>
        <ThemedText style={TextStyles.title} accessibilityRole="header">
          Get seen by the right diaspora audience
        </ThemedText>
        <ThemedText style={TextStyles.body} themeColor="textSecondary">
          Boost your posts or run campaigns to reach people in other communities,
          countries and origin groups — no separate account needed.
        </ThemedText>
      </View>

      {/* Use cases */}
      <View style={styles.section}>
        <ThemedText style={TextStyles.overline} themeColor="textSecondary">
          WHAT YOU CAN DO
        </ThemedText>
        {USE_CASES.map((uc) => (
          <View key={uc.title} style={styles.useCaseRow}>
            <View
              style={[
                styles.useCaseIcon,
                { backgroundColor: theme.brandSubtle },
              ]}
            >
              <Ionicons name={uc.icon} size={22} color={theme.brand} />
            </View>
            <View style={styles.useCaseText}>
              <ThemedText style={TextStyles.name}>{uc.title}</ThemedText>
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                {uc.body}
              </ThemedText>
            </View>
          </View>
        ))}
      </View>

      {/* How it works */}
      <View style={styles.section}>
        <ThemedText style={TextStyles.overline} themeColor="textSecondary">
          HOW IT WORKS
        </ThemedText>
        {HOW_STEPS.map((step, i) => (
          <View key={step} style={styles.stepRow}>
            <View style={[styles.stepBadge, { backgroundColor: theme.brandSubtle }]}>
              <ThemedText style={[styles.stepNum, { color: theme.brand }]}>
                {i + 1}
              </ThemedText>
            </View>
            <ThemedText style={[TextStyles.body, styles.flex]}>{step}</ThemedText>
          </View>
        ))}
      </View>

      {/* Pricing note */}
      <View
        style={[styles.pricingNote, { backgroundColor: theme.surface, borderColor: theme.borderDefault }]}
      >
        <Ionicons name="wallet-outline" size={20} color={theme.textSecondary} />
        <View style={styles.flex}>
          <ThemedText style={TextStyles.name}>
            Transparent pricing
          </ThemedText>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            Pay per view, per click, or a flat daily rate — you choose. Start from
            as little as $5.
          </ThemedText>
        </View>
      </View>

      {/* Actions */}
      <View style={styles.actions}>
        <PrimaryButton
          label="Get started"
          onPress={() => finish("/(app)/ads")}
        />
        <PrimaryButton
          label="Create a campaign"
          variant="secondary"
          onPress={() => finish("/(app)/ads/campaigns/new")}
        />
      </View>
    </AdsShell>
  );
}

const styles = StyleSheet.create({
  hero: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.xl,
    padding: Spacing.three,
    gap: Spacing.two + 4,
    overflow: "hidden",
  },
  artwork: {
    height: 140,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  blob: { position: "absolute", borderRadius: 999 },
  blobLeft: { width: 220, height: 220, top: -60, left: -40 },
  blobRight: { width: 180, height: 180, right: -30, bottom: -40 },
  iconDisc: {
    width: 96,
    height: 96,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "-6deg" }],
  },
  section: { gap: Spacing.three - 4 },
  useCaseRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.three - 4,
  },
  useCaseIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  useCaseText: { flex: 1, gap: 2 },
  stepRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
  },
  stepBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  stepNum: {
    fontFamily: Fonts.bold,
    fontSize: 14,
    lineHeight: 18,
  },
  flex: { flex: 1 },
  pricingNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.three - 4,
    padding: Spacing.three,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actions: { gap: Spacing.two },
});
