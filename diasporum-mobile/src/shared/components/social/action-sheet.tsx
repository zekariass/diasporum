/**
 * ActionSheet — bottom sheet of grouped actions with optional in-sheet
 * confirmation and sub-pages (e.g. report reasons).
 * Spec: docs/design/social/SOCIAL_COMPONENT_GUIDELINES.md §11.
 *
 * Replaces the anchored popover and raw Alert menus on social surfaces:
 * works one-handed, scales with Dynamic Type and long Ethiopic labels.
 */
import React, { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import type { ComponentProps } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { IconSize, TextStyles } from "@/shared/theme/text-styles";
import { SheetModal } from "@/shared/components/sheet-modal";

type IconName = ComponentProps<typeof Ionicons>["name"];

export interface ActionSheetItem {
  key: string;
  label: string;
  icon?: IconName;
  destructive?: boolean;
  /** Accessibility label override (defaults to `label`). */
  accessibilityLabel?: string;
  /** Ask before running: shows the message + confirm button in the sheet. */
  confirm?: { message: string; confirmLabel: string; confirmA11yLabel?: string; cancelA11yLabel?: string };
  /** Opens a nested page of items instead of running. */
  page?: { title: string; items: ActionSheetItem[] };
  onPress?: () => void;
}

export interface ActionSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  /** Groups are separated by hairlines. Empty groups are skipped. */
  groups: ActionSheetItem[][];
  testID?: string;
}

type View_ =
  | { kind: "root" }
  | { kind: "confirm"; item: ActionSheetItem }
  | { kind: "page"; item: ActionSheetItem };

export function ActionSheet({
  visible,
  onClose,
  title,
  groups,
  testID,
}: ActionSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<View_>({ kind: "root" });

  // Every open starts at the root page — reset during render when the sheet
  // is dismissed (avoids a synchronous setState inside an effect).
  const [prevVisible, setPrevVisible] = useState(visible);
  if (prevVisible !== visible) {
    setPrevVisible(visible);
    if (!visible) setView({ kind: "root" });
  }

  const run = (item: ActionSheetItem) => {
    if (item.page) return setView({ kind: "page", item });
    if (item.confirm) return setView({ kind: "confirm", item });
    onClose();
    item.onPress?.();
  };

  const row = (item: ActionSheetItem) => {
    const color = item.destructive ? theme.error : theme.text;
    return (
      <Pressable
        key={item.key}
        onPress={() => run(item)}
        accessibilityRole="button"
        accessibilityLabel={item.accessibilityLabel ?? item.label}
        style={({ pressed }) => [
          styles.item,
          pressed && { backgroundColor: theme.pressed },
        ]}
      >
        {item.icon ? (
          <Ionicons name={item.icon} size={IconSize.menu} color={color} />
        ) : null}
        <ThemedText style={[TextStyles.body, styles.itemText, { color }]}>
          {item.label}
        </ThemedText>
        {item.page ? (
          <Ionicons
            name="chevron-forward"
            size={16}
            color={theme.textSecondary}
          />
        ) : null}
      </Pressable>
    );
  };

  const visibleGroups = groups.filter((g) => g.length > 0);

  let content: React.ReactNode;
  if (view.kind === "confirm" && view.item.confirm) {
    const { confirm } = view.item;
    content = (
      <View style={styles.confirm}>
        <ThemedText style={[TextStyles.body, styles.confirmText]}>
          {confirm.message}
        </ThemedText>
        <Pressable
          onPress={() => {
            onClose();
            view.item.onPress?.();
          }}
          accessibilityRole="button"
          accessibilityLabel={confirm.confirmA11yLabel ?? confirm.confirmLabel}
          style={({ pressed }) => [
            styles.confirmBtn,
            {
              backgroundColor: view.item.destructive ? theme.error : theme.brand,
            },
            pressed && styles.pressed,
          ]}
        >
          <ThemedText
            style={[
              TextStyles.button,
              // Text on the error fill: white (light) / black (dark) – both ≥ 4.5:1.
              { color: view.item.destructive ? theme.background : theme.textOnBrand },
            ]}
          >
            {confirm.confirmLabel}
          </ThemedText>
        </Pressable>
        <Pressable
          onPress={() => setView({ kind: "root" })}
          accessibilityRole="button"
          accessibilityLabel={confirm.cancelA11yLabel ?? "Cancel"}
          style={({ pressed }) => [
            styles.confirmBtn,
            { backgroundColor: theme.backgroundElement },
            pressed && styles.pressed,
          ]}
        >
          <ThemedText style={TextStyles.button}>Cancel</ThemedText>
        </Pressable>
      </View>
    );
  } else if (view.kind === "page" && view.item.page) {
    const { page } = view.item;
    content = (
      <>
        <View style={styles.pageHeader}>
          <Pressable
            onPress={() => setView({ kind: "root" })}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={TextStyles.headline} accessibilityRole="header">
            {page.title}
          </ThemedText>
        </View>
        <ScrollView bounces={false}>{page.items.map(row)}</ScrollView>
      </>
    );
  } else {
    content = (
      <>
        {title ? (
          <ThemedText
            style={[TextStyles.caption, styles.title]}
            themeColor="textSecondary"
            numberOfLines={2}
          >
            {title}
          </ThemedText>
        ) : null}
        {visibleGroups.map((group, i) => (
          <View
            key={group.map((g) => g.key).join("|")}
            style={
              i > 0
                ? {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: theme.divider,
                  }
                : undefined
            }
          >
            {group.map(row)}
          </View>
        ))}
      </>
    );
  }

  return (
    <SheetModal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root} testID={testID}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close menu"
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.elevated,
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
          accessibilityViewIsModal
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />
          {content}
        </View>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 8,
    maxHeight: "85%",
    width: "100%",
    maxWidth: 600,
    alignSelf: "center",
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: 8,
  },
  title: { paddingHorizontal: 20, paddingVertical: 8 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 52,
    paddingHorizontal: 20,
  },
  itemText: { flex: 1 },
  confirm: { paddingHorizontal: 20, paddingVertical: 8, gap: 10 },
  confirmText: { textAlign: "center", marginBottom: 6 },
  confirmBtn: {
    minHeight: 48,
    borderRadius: 9999,
    alignItems: "center",
    justifyContent: "center",
  },
  pageHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  pressed: { opacity: 0.7 },
});
