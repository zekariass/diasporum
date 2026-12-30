/**
 * Settings surfaces (Figma "Top App Bar" and "List Row"): the back / title /
 * more bar, the overline that heads a group, and the icon-tile row.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function ScreenBar({
  title,
  onBack = safeBackOrHome,
  onMore,
}: {
  title: string;
  onBack?: () => void;
  onMore?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.bar}>
      <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t("common.backShort")} style={styles.barIcon}>
        <Ionicons name="chevron-back" size={22} color={theme.text} />
      </Pressable>
      <ThemedText style={[TextStyles.headline, styles.barTitle]} accessibilityRole="header" numberOfLines={1}>
        {title}
      </ThemedText>
      {onMore ? (
        <Pressable onPress={onMore} accessibilityRole="button" accessibilityLabel={t("common.moreOptions")} style={styles.barIcon}>
          <Ionicons name="ellipsis-horizontal" size={22} color={theme.text} />
        </Pressable>
      ) : (
        <View style={styles.barIcon} />
      )}
    </View>
  );
}

export function GroupLabel({ children }: { children: string }) {
  return (
    <ThemedText style={[TextStyles.overline, styles.group]} themeColor="textSecondary" accessibilityRole="header">
      {children}
    </ThemedText>
  );
}

export function SettingsRow({
  icon,
  title,
  subtitle,
  value,
  trailing,
  onPress,
  destructive = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  value?: string;
  /** A control such as a toggle; the row itself is then not pressable. */
  trailing?: React.ReactNode;
  onPress?: () => void;
  destructive?: boolean;
}) {
  const theme = useTheme();
  const tint = destructive ? theme.danger : theme.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessible={!!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={onPress ? (value ? `${title}, ${value}` : title) : undefined}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.tile, { backgroundColor: destructive ? theme.dangerSubtle : theme.surface }]}>
        <Ionicons name={icon} size={20} color={tint} />
      </View>
      <View style={subtitle ? styles.copy : styles.titleOnly}>
        <ThemedText style={[TextStyles.name, { color: tint }]}>{title}</ThemedText>
        {subtitle ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">{subtitle}</ThemedText>
        ) : null}
      </View>
      {value ? (
        <ThemedText
          style={[TextStyles.secondary, subtitle ? styles.fixedValue : styles.value]}
          themeColor="textSecondary"
          // Two lines: a community name like "Ethiopians in UK" was cut to "Ethiopians in …".
          numberOfLines={2}
        >
          {value}
        </ThemedText>
      ) : null}
      {onPress && !destructive ? (
        <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
      ) : null}
      {trailing}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", height: 52, paddingHorizontal: 4 },
  barTitle: { flex: 1, textAlign: "center" },
  barIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  group: { paddingHorizontal: Spacing.three, paddingTop: 12, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: Spacing.three, paddingVertical: 12 },
  tile: { width: 36, height: 36, borderRadius: BorderRadius.sm, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, gap: 2 },
  // Without a subtitle the title keeps its one line and a long value truncates.
  titleOnly: { flexGrow: 1 },
  value: { flexShrink: 1, textAlign: "right" },
  fixedValue: { maxWidth: "45%" },
  pressed: { opacity: 0.6 },
});
