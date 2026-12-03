/**
 * CommunityPickerSheet — presentational bottom sheet for choosing one or
 * several communities.
 *
 * Data-agnostic: callers pass `items` plus loading/error/paging props. When
 * `onSearchChange` is provided the caller drives the results (remote search,
 * debounced in `useCommunitySearch`); otherwise the sheet filters `items`
 * locally by name/slug/description. Selection is controlled via `selected` +
 * `onToggle` — in single mode the parent closes the sheet, in multiple mode
 * the footer Done button confirms.
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { PrimaryButton } from "@/shared/components/primary-button";
import type { CommunityRef } from "../types/community-targeting.types";
import { CommunityListItem } from "./community-list-item";
import { CommunitySearchInput } from "./community-search-input";
import { SelectedCommunityChips } from "./selected-community-chips";

export interface CommunityPickerSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  mode?: "single" | "multiple";

  /** Rows for the current result set. */
  items: CommunityRef[];
  /** True while the first page is loading (list replaced by a spinner). */
  loading?: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  onEndReached?: () => void;
  error?: string | null;
  onRetry?: () => void;

  /** Controlled selection — chips render from this, not from `items`. */
  selected: CommunityRef[];
  onToggle: (community: CommunityRef) => void;
  /** Multiple-mode Done action (closes the sheet). */
  onConfirm?: () => void;
  confirmLabel?: string;
  /** Optional footer action that clears the selection (multiple mode). */
  onClear?: () => void;

  /** Hard cap on selections — extra rows become disabled with an explanation. */
  maxSelections?: number;
  emptyText?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  /** When provided, search keystrokes go to the caller (remote results);
   *  when absent, `items` are filtered locally. */
  onSearchChange?: (query: string) => void;
}

export function CommunityPickerSheet({
  visible,
  onClose,
  title = "Select community",
  mode = "single",
  items,
  loading = false,
  loadingMore = false,
  hasMore = false,
  onEndReached,
  error = null,
  onRetry,
  selected,
  onToggle,
  onConfirm,
  confirmLabel = "Done",
  onClear,
  maxSelections,
  emptyText = "No communities found.",
  searchPlaceholder = "Search communities…",
  searchable = true,
  onSearchChange,
}: CommunityPickerSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");

  // Fresh query each time the sheet opens — state updates in the effect body
  // are intentional here (mounted-modal pattern used across the app).
  useEffect(() => {
    if (!visible) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuery("");
  }, [visible]);

  const selectedIds = useMemo(
    () => new Set(selected.map((c) => c.id)),
    [selected],
  );
  const atLimit =
    maxSelections != null && selected.length >= maxSelections;

  const displayed = useMemo(() => {
    if (onSearchChange) return items; // caller already filtered
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.slug?.toLowerCase().includes(q) ||
        c.description?.toLowerCase().includes(q),
    );
  }, [items, query, onSearchChange]);

  const showEmptyState = !loading && !error && displayed.length === 0;
  const searchingRemotely = onSearchChange != null;

  return (
    <Modal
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
          style={[styles.backdrop, { backgroundColor: theme.scrim }]}
          onPress={onClose}
          accessibilityLabel={`Close ${title}`}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.border,
              paddingBottom: Math.max(insets.bottom, Spacing.three),
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          {/* Header: title + selection count + close */}
          <View style={styles.header}>
            <View style={styles.headerText}>
              <ThemedText style={styles.title}>{title}</ThemedText>
              {mode === "multiple" && selected.length > 0 ? (
                <ThemedText
                  style={styles.count}
                  themeColor="textSecondary"
                >
                  {selected.length}
                  {maxSelections != null ? ` of ${maxSelections}` : ""}{" "}
                  selected
                </ThemedText>
              ) : null}
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Close ${title}`}
              style={styles.close}
            >
              <Ionicons name="close" size={22} color={theme.text} />
            </Pressable>
          </View>

          {searchable ? (
            <View style={styles.searchWrap}>
              <CommunitySearchInput
                value={query}
                onChangeText={(v) => {
                  setQuery(v);
                  onSearchChange?.(v);
                }}
                placeholder={searchPlaceholder}
              />
            </View>
          ) : null}

          {mode === "multiple" && selected.length > 0 ? (
            <View style={styles.chipsWrap}>
              <SelectedCommunityChips
                communities={selected}
                onRemove={onToggle}
              />
            </View>
          ) : null}

          {atLimit ? (
            <View
              style={[
                styles.limitNote,
                { backgroundColor: theme.primarySurface },
              ]}
            >
              <Ionicons
                name="information-circle-outline"
                size={15}
                color={theme.primary}
              />
              <ThemedText
                style={[styles.limitText, { color: theme.primary }]}
              >
                You can select up to {maxSelections} communities. Remove one
                to pick another.
              </ThemedText>
            </View>
          ) : null}

          {error && displayed.length === 0 ? (
            <View style={styles.state}>
              <ThemedText style={{ color: theme.error }}>{error}</ThemedText>
              {onRetry ? (
                <PrimaryButton
                  label="Try again"
                  variant="secondary"
                  onPress={onRetry}
                />
              ) : null}
            </View>
          ) : loading && displayed.length === 0 ? (
            <View style={styles.state}>
              <ActivityIndicator color={theme.primary} />
              <ThemedText themeColor="textSecondary">
                Loading communities…
              </ThemedText>
            </View>
          ) : (
            <FlatList
              data={displayed}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              style={styles.list}
              contentContainerStyle={styles.listContent}
              onEndReached={onEndReached}
              onEndReachedThreshold={0.4}
              ListEmptyComponent={
                showEmptyState ? (
                  <ThemedText
                    style={styles.empty}
                    themeColor="textSecondary"
                  >
                    {emptyText}
                  </ThemedText>
                ) : undefined
              }
              ListFooterComponent={
                loadingMore ? (
                  <ActivityIndicator
                    style={styles.moreSpinner}
                    color={theme.primary}
                  />
                ) : error ? (
                  <Pressable
                    onPress={onRetry}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading communities"
                    style={styles.inlineRetry}
                  >
                    <ThemedText
                      style={[styles.inlineRetryText, { color: theme.error }]}
                    >
                      Couldn&apos;t load more — tap to retry
                    </ThemedText>
                  </Pressable>
                ) : hasMore ? (
                  <View style={styles.moreSpinner} />
                ) : undefined
              }
              renderItem={({ item }) => {
                const isSelected = selectedIds.has(item.id);
                return (
                  <CommunityListItem
                    community={item}
                    selected={isSelected}
                    multi={mode === "multiple"}
                    disabled={!isSelected && atLimit}
                    onPress={() => {
                      if (!isSelected && atLimit) return;
                      onToggle(item);
                    }}
                  />
                );
              }}
            />
          )}

          {searchingRemotely && loading && displayed.length > 0 ? (
            <View style={styles.refreshNote}>
              <ActivityIndicator size="small" color={theme.primary} />
            </View>
          ) : null}

          {mode === "multiple" ? (
            <View
              style={[styles.footer, { borderTopColor: theme.border }]}
            >
              {selected.length > 0 && onClear ? (
                <Pressable
                  onPress={onClear}
                  accessibilityRole="button"
                  accessibilityLabel="Clear all communities"
                  style={[styles.footerBtn, { borderColor: theme.border }]}
                >
                  <ThemedText style={styles.footerBtnText}>
                    Clear all
                  </ThemedText>
                </Pressable>
              ) : null}
              <Pressable
                onPress={onConfirm ?? onClose}
                accessibilityRole="button"
                accessibilityLabel={confirmLabel}
                style={[
                  styles.footerBtn,
                  styles.footerBtnGrow,
                  { backgroundColor: BrandColors.primary },
                ]}
              >
                <ThemedText
                  style={[
                    styles.footerBtnText,
                    { color: BrandColors.white },
                  ]}
                >
                  {confirmLabel}
                </ThemedText>
              </Pressable>
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: { flex: 1 },
  backdrop: { flex: 1 },
  sheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: "88%",
    paddingHorizontal: Spacing.four,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginTop: Spacing.two,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    gap: Spacing.two,
  },
  headerText: { flex: 1, gap: 1 },
  title: { fontSize: 19, lineHeight: 25, fontWeight: "800" },
  count: { fontSize: 12, lineHeight: 16 },
  close: {
    minHeight: 44,
    minWidth: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  searchWrap: { paddingBottom: Spacing.two },
  chipsWrap: { paddingBottom: Spacing.two },
  limitNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.md,
    padding: Spacing.two,
    marginBottom: Spacing.two,
  },
  limitText: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: "600" },
  state: {
    alignItems: "center",
    gap: Spacing.three,
    paddingVertical: Spacing.five,
  },
  list: { flexGrow: 0, flexShrink: 1 },
  listContent: { gap: Spacing.two, paddingBottom: Spacing.four },
  empty: {
    textAlign: "center",
    paddingVertical: Spacing.five,
    fontSize: 14,
  },
  moreSpinner: { paddingVertical: Spacing.three },
  inlineRetry: { alignItems: "center", paddingVertical: Spacing.three },
  inlineRetryText: { fontSize: 12, fontWeight: "600" },
  refreshNote: { alignItems: "center", paddingVertical: Spacing.one },
  footer: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: Spacing.two,
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerBtn: {
    minHeight: 44,
    minWidth: 96,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
  },
  footerBtnGrow: { flex: 1 },
  footerBtnText: { fontSize: 14, lineHeight: 19, fontWeight: "700" },
});
