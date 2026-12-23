import React from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { blackAlpha } from '@/constants/theme';
import { SheetModal } from "@/shared/components/sheet-modal";

/** Keyboard-safe bottom-sheet wrapper shared by dashboard filter/sort sheets. */
export function Sheet({
  visible,
  title,
  onClose,
  children,
  footer,
  scrollRef,
  closeSide = "right",
  trailing,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  scrollRef?: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  /** "left" places the close control before the title (filter-sheet style). */
  closeSide?: "left" | "right";
  /** Optional action on the opposite side from the close control (e.g. Reset). */
  trailing?: React.ReactNode;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <SheetModal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.modalRoot}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityLabel={`Close ${title}`}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: theme.background,
              borderColor: theme.border,
              paddingBottom: Math.max(insets.bottom, Spacing.three),
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />
          <View
            style={[
              styles.sheetHeader,
              closeSide === "left" && styles.sheetHeaderCentered,
            ]}
          >
            {closeSide === "left" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Close ${title}`}
                onPress={onClose}
                style={styles.close}
              >
                <Ionicons name="close" size={22} color={theme.text} />
              </Pressable>
            ) : null}
            <ThemedText
              style={[
                styles.sheetTitle,
                closeSide === "left" && styles.sheetTitleCentered,
              ]}
            >
              {title}
            </ThemedText>
            {closeSide === "left" ? (
              (trailing ?? <View style={styles.close} />)
            ) : (
              <>
                {trailing}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Close ${title}`}
                  onPress={onClose}
                  style={styles.close}
                >
                  <Ionicons name="close" size={22} color={theme.text} />
                </Pressable>
              </>
            )}
          </View>
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.sheetBody}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer ? (
            <View style={[styles.footer, { borderTopColor: theme.border }]}>
              {footer}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  modalRoot: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: blackAlpha(0.4) },
  sheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: "88%",
    paddingBottom: Spacing.four,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  sheetTitle: { fontSize: 19, lineHeight: 25, fontWeight: "800" },
  sheetHeaderCentered: { gap: Spacing.two },
  sheetTitleCentered: { flex: 1, textAlign: "center" },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginTop: Spacing.two,
  },
  footer: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  close: {
    minHeight: 44,
    minWidth: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetBody: {
    paddingHorizontal: Spacing.four,
    gap: Spacing.three,
    paddingBottom: Spacing.four,
  },
});
