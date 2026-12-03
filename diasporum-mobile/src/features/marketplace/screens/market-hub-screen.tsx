/**
 * MarketHubScreen — the Market tab: one visible destination for all the
 * app's marketplace features (Shopping, Jobs, Services, Properties,
 * Vehicles, Business Directory, Spare Bag). Each module shows as a
 * navigable section card with live preview rows; the full feature screens
 * stay one tap away on their own routes.
 */

import React, { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { NavDrawerButton } from "@/core/navigation/nav-drawer-button";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { HubSectionCard } from "../components/hub-section-card";
import { useMarketHub } from "../hooks/use-market-hub";

export default function MarketHubScreen() {
  const theme = useTheme();
  const [reloadKey, setReloadKey] = useState(0);
  const sections = useMarketHub({ reloadKey });
  const loading = sections.some((s) => s.count === undefined);

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <NavDrawerButton />
          <View style={styles.headerCopy}>
            <ThemedText style={styles.title}>Market</ThemedText>
            <ThemedText style={styles.subtitle} themeColor="textSecondary">
              Shopping, events and businesses in your community
            </ThemedText>
          </View>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={() => setReloadKey((k) => k + 1)}
              tintColor={theme.textSecondary}
              colors={[theme.text]}
            />
          }
          showsVerticalScrollIndicator={false}
        >
          {sections.map((section) => (
            <HubSectionCard key={section.key} section={section} />
          ))}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
    height: 60,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerCopy: { flex: 1, minWidth: 0, gap: 1 },
  title: { fontSize: 20, fontWeight: "700", lineHeight: 24 },
  subtitle: { fontSize: 13, lineHeight: 16 },
  scroll: { flex: 1 },
  content: { paddingBottom: Spacing.four, flexGrow: 1 },
});
