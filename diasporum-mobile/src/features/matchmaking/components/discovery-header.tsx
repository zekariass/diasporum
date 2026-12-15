/** Dating discovery top bar: back, title, safety and preferences. */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { useTheme } from "@/hooks/use-theme";
import { TextStyles } from "@/shared/theme/text-styles";

function IconButton({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={22} color={theme.text} />
    </Pressable>
  );
}

export function DiscoveryHeader({ title }: { title: string }) {
  return (
    <View style={styles.bar}>
      <IconButton icon="chevron-back" label="Back" onPress={safeBackOrHome} />
      <ThemedText style={[TextStyles.headline, styles.title]} accessibilityRole="header">
        {title}
      </ThemedText>
      <IconButton
        icon="shield-checkmark-outline"
        label="Safety and settings"
        onPress={() => router.push("/(app)/matchmaking/settings" as never)}
      />
      <IconButton
        icon="options-outline"
        label="Discovery preferences"
        onPress={() => router.push("/(app)/matchmaking/preferences" as never)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", height: 52, paddingHorizontal: 4 },
  title: { flex: 1, textAlign: "center", paddingLeft: 44 },
  icon: { minWidth: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.6 },
});
