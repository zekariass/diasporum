/** Shown for a link that leads nowhere, in place of Expo Router's developer page. */
import React from "react";
import { StyleSheet } from "react-native";
import { Stack, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { t } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export default function NotFoundScreen() {
  const router = useRouter();
  const theme = useTheme();
  return (
    <ThemedView style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <Ionicons name="compass-outline" size={48} color={theme.textSecondary} />
      <ThemedText style={[TextStyles.title, styles.center]} accessibilityRole="header">{t("notFound.title")}</ThemedText>
      <ThemedText style={[TextStyles.body, styles.center]} themeColor="textSecondary">{t("notFound.body")}</ThemedText>
      <PrimaryButton label={t("notFound.home")} onPress={() => router.replace("/")} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", justifyContent: "center", padding: Spacing.four, gap: Spacing.three },
  center: { textAlign: "center" },
});
