/**
 * "Your business" sheet — the directory's owner entry points (create a
 * profile, manage the ones you run, saved businesses) behind one header
 * button, so the directory home stays free of secondary controls.
 */
import React, { type ComponentProps } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Sheet } from "@/shared/components/sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useBrandFill } from "./directory-ui";

type IconName = ComponentProps<typeof Ionicons>["name"];

export interface DirectoryMenuItem {
  key: string;
  label: string;
  hint: string;
  icon: IconName;
  /** The highlighted first row (creating a profile). */
  primary?: boolean;
  route: string;
}

export const DIRECTORY_MENU_ITEMS: DirectoryMenuItem[] = [
  {
    key: "create",
    label: "Create a business profile",
    hint: "Starts as a private draft you can publish later.",
    icon: "add",
    primary: true,
    route: "/(app)/businesses/create",
  },
  {
    key: "manage",
    label: "My business profiles",
    hint: "Edit details, photos, branches and reviews.",
    icon: "briefcase-outline",
    route: "/(app)/businesses/manage",
  },
  {
    key: "saved",
    label: "Saved businesses",
    hint: "Businesses you bookmarked.",
    icon: "bookmark-outline",
    route: "/(app)/businesses/saved",
  },
];

export function DirectoryMenuSheet({
  onClose,
  onSelect,
}: {
  onClose: () => void;
  onSelect: (route: string) => void;
}) {
  const theme = useTheme();
  const fill = useBrandFill();
  return (
    <Sheet visible title="Your business" onClose={onClose}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.lead}>
        Add a profile or manage the ones you run.
      </ThemedText>
      {DIRECTORY_MENU_ITEMS.map((item) => (
        <Pressable
          key={item.key}
          accessibilityRole="button"
          accessibilityLabel={item.label}
          onPress={() => onSelect(item.route)}
          style={({ pressed }) => [
            styles.row,
            {
              borderColor: item.primary ? fill : theme.border,
              backgroundColor: item.primary ? theme.primarySurface : "transparent",
            },
            pressed && styles.pressed,
          ]}
        >
          <View
            style={[
              styles.icon,
              { backgroundColor: item.primary ? fill : theme.backgroundElement },
            ]}
          >
            <Ionicons
              name={item.icon}
              size={22}
              color={item.primary ? theme.textOnBrand : theme.text}
            />
          </View>
          <View style={styles.copy}>
            <ThemedText style={styles.title}>{item.label}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {item.hint}
            </ThemedText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
        </Pressable>
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  lead: { marginTop: -Spacing.one },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    minHeight: 72,
  },
  pressed: { opacity: 0.85 },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 16, lineHeight: 21, fontWeight: "700" },
});
