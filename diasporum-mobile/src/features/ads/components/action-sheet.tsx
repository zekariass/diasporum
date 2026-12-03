/**
 * ActionSheet — bottom-sheet action menu for campaign and creative rows.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Sheet } from "@/shared/components/sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { IconName } from "./ads-ui";

export interface ActionSheetItem {
  key: string;
  label: string;
  icon: IconName;
  destructive?: boolean;
  disabled?: boolean;
  description?: string;
  onPress: () => void;
}

export function ActionSheet({
  visible,
  title,
  actions,
  onClose,
}: {
  visible: boolean;
  title: string;
  actions: ActionSheetItem[];
  onClose: () => void;
}) {
  const theme = useTheme();
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <View style={styles.list}>
        {actions.map((action) => {
          const color = action.destructive ? theme.error : theme.text;
          return (
            <Pressable
              key={action.key}
              onPress={() => {
                onClose();
                if (!action.disabled) action.onPress();
              }}
              disabled={action.disabled}
              accessibilityRole="button"
              accessibilityState={{ disabled: action.disabled }}
              accessibilityLabel={action.label}
              style={({ pressed }) => [
                styles.row,
                { borderBottomColor: theme.border },
                pressed && !action.disabled && { backgroundColor: theme.pressed },
                action.disabled && styles.disabled,
              ]}
            >
              <View
                style={[
                  styles.iconWrap,
                  { backgroundColor: action.destructive ? theme.errorSurface : theme.backgroundElement },
                ]}
              >
                <Ionicons name={action.icon} size={18} color={color} />
              </View>
              <View style={styles.copy}>
                <ThemedText style={[styles.label, { color }]}>{action.label}</ThemedText>
                {action.description ? (
                  <ThemedText style={styles.description} themeColor="textSecondary">
                    {action.description}
                  </ThemedText>
                ) : null}
              </View>
              <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { borderRadius: BorderRadius.lg, overflow: "hidden" },
  row: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.one,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, gap: 1 },
  label: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  description: { fontSize: 12, lineHeight: 16 },
  disabled: { opacity: 0.45 },
});
