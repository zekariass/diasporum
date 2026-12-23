/**
 * OptionPickerModal — searchable full-screen list for choosing a community,
 * country, interest or listing. Options load lazily when the modal opens;
 * search filters locally, or calls `search` when the list is server-searched.
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { PickOption } from "../types/advertiser-types";
import { SheetModal } from "@/shared/components/sheet-modal";

interface Props {
  visible: boolean;
  title: string;
  /** Loads options; receives the search term when `serverSearch` is set. */
  load: (search?: string) => Promise<PickOption[]>;
  serverSearch?: boolean;
  /** Ids already chosen — shown with a check mark. */
  selectedIds?: string[];
  emptyText?: string;
  onPick: (option: PickOption) => void;
  onClose: () => void;
}

export function OptionPickerModal({
  visible,
  title,
  load,
  serverSearch,
  selectedIds = [],
  emptyText = "Nothing to choose from.",
  onPick,
  onClose,
}: Props) {
  const theme = useTheme();
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState<PickOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const term = serverSearch ? search.trim() : "";

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      load(term || undefined)
        .then((items) => {
          if (!cancelled) {
            setOptions(items);
            setFailed(false);
          }
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    }, term ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [visible, load, term]);

  const shown = useMemo(() => {
    if (!options) return [];
    if (serverSearch) return options;
    const q = search.trim().toLowerCase();
    return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
  }, [options, search, serverSearch]);

  return (
    <SheetModal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
        <View style={styles.header}>
          <ThemedText type="subtitle" style={styles.title}>
            {title}
          </ThemedText>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12}>
            <Ionicons name="close" size={26} color={theme.text} />
          </Pressable>
        </View>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search"
          placeholderTextColor={theme.textSecondary}
          autoCorrect={false}
          accessibilityLabel="Search"
          style={[
            styles.search,
            { borderColor: theme.border, color: theme.text, backgroundColor: theme.backgroundElement },
          ]}
        />
        {failed ? (
          <ThemedText style={styles.empty} themeColor="textSecondary">
            Couldn&apos;t load options. Close and try again.
          </ThemedText>
        ) : options === null ? (
          <ActivityIndicator style={styles.empty} />
        ) : (
          <FlatList
            data={shown}
            keyExtractor={(o) => o.id}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <ThemedText style={styles.empty} themeColor="textSecondary">
                {emptyText}
              </ThemedText>
            }
            renderItem={({ item }) => {
              const picked = selectedIds.includes(item.id);
              return (
                <Pressable
                  onPress={() => onPick(item)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: picked }}
                  accessibilityLabel={item.label}
                  style={({ pressed }) => [
                    styles.row,
                    { borderColor: theme.border },
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.rowText}>
                    <ThemedText style={styles.rowLabel}>{item.label}</ThemedText>
                    {item.detail ? (
                      <ThemedText style={styles.rowDetail} themeColor="textSecondary">
                        {item.detail}
                      </ThemedText>
                    ) : null}
                  </View>
                  {picked ? <Ionicons name="checkmark" size={20} color={theme.brand} /> : null}
                </Pressable>
              );
            }}
          />
        )}
      </SafeAreaView>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  title: { flex: 1, fontSize: 20 },
  search: {
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    minHeight: 44,
    fontSize: 15,
  },
  empty: { textAlign: "center", padding: Spacing.four },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontSize: 15, lineHeight: 20 },
  rowDetail: { fontSize: 12, lineHeight: 16 },
  pressed: { opacity: 0.7 },
});
