/**
 * Language picker bottom sheet — same Modal + spring + drag-to-dismiss pattern
 * as CountryPickerSheet, simplified to a flat searchable list of the active
 * taxonomy languages. Used by the post translate action; the viewer's last
 * choice is preselected via `selectedCode`.
 */

import React, { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  Animated,
  FlatList,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { LanguageView } from "@/features/communities/types/community-types";
import { StaticColors, blackAlpha } from '@/constants/theme';

const LanguageRow = memo(function LanguageRow({
  language,
  selected,
  onPress,
}: {
  language: LanguageView;
  selected: boolean;
  onPress: (language: LanguageView) => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => onPress(language)}
      accessibilityRole="button"
      accessibilityLabel={language.displayName}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.row,
        selected && { backgroundColor: theme.primarySurface },
        pressed && !selected && { backgroundColor: theme.backgroundSelected },
      ]}
    >
      <View
        style={[
          styles.codeBadge,
          { backgroundColor: theme.backgroundSelected },
          selected && { backgroundColor: theme.primarySurface },
        ]}
      >
        <ThemedText
          style={[styles.codeBadgeText, selected && { color: theme.primary }]}
        >
          {language.languageCode.toUpperCase()}
        </ThemedText>
      </View>
      <ThemedText
        numberOfLines={1}
        style={[styles.rowName, selected && { color: theme.primary }]}
      >
        {language.displayName}
      </ThemedText>
      <View
        style={[
          styles.radio,
          { borderColor: selected ? theme.primary : theme.border },
          selected && { backgroundColor: theme.primary },
        ]}
      >
        {selected ? (
          <Ionicons name="checkmark" size={14} color={StaticColors.white} />
        ) : null}
      </View>
    </Pressable>
  );
});

function SkeletonRows() {
  const theme = useTheme();
  return (
    <View style={styles.skeleton} accessibilityLabel="Loading languages">
      {Array.from({ length: 7 }, (_, i) => (
        <View key={i} style={styles.row}>
          <View
            style={[styles.skelBadge, { backgroundColor: theme.backgroundSelected }]}
          />
          <View
            style={[
              styles.skelLine,
              { width: `${42 + ((i * 19) % 38)}%`, backgroundColor: theme.backgroundSelected },
            ]}
          />
        </View>
      ))}
    </View>
  );
}

export function LanguagePickerSheet({
  visible,
  title = "Translate to",
  languages,
  selectedCode,
  onSelect,
  onClose,
  loading = false,
  error = null,
  onRetry,
}: {
  visible: boolean;
  title?: string;
  languages: readonly LanguageView[];
  selectedCode: string | null;
  onSelect: (language: LanguageView) => void;
  onClose: () => void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const sheetHeight = Math.min(windowHeight * 0.82, 680);
  const [translateY] = useState(() => new Animated.Value(sheetHeight));
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!visible) return;
    translateY.setValue(sheetHeight);
    Animated.spring(translateY, {
      toValue: 0,
      damping: 24,
      stiffness: 240,
      mass: 0.9,
      useNativeDriver: true,
    }).start();
  }, [visible, sheetHeight, translateY]);

  const close = useCallback(() => {
    setQuery("");
    onClose();
  }, [onClose]);

  const pick = useCallback(
    (language: LanguageView) => {
      onSelect(language);
      close();
    },
    [onSelect, close],
  );

  const dragToDismiss = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          g.dy > 4 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => translateY.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > 120 || g.vy > 1.2) {
            Animated.timing(translateY, {
              toValue: sheetHeight,
              duration: 180,
              useNativeDriver: true,
            }).start(close);
          } else {
            Animated.spring(translateY, {
              toValue: 0,
              damping: 20,
              stiffness: 260,
              useNativeDriver: true,
            }).start();
          }
        },
      }),
    [translateY, sheetHeight, close],
  );

  const backdropOpacity = translateY.interpolate({
    inputRange: [0, sheetHeight],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? languages.filter(
          (l) =>
            l.displayName.toLowerCase().includes(q) ||
            l.languageCode.toLowerCase().startsWith(q),
        )
      : languages;
    // Selected language pinned to the top, rest alphabetical by name.
    return [...list].sort((a, b) => {
      const sa = a.languageCode === selectedCode ? 0 : 1;
      const sb = b.languageCode === selectedCode ? 0 : 1;
      return sa - sb || a.displayName.localeCompare(b.displayName);
    });
  }, [languages, query, selectedCode]);

  let content: React.ReactNode;
  if (loading) {
    content = <SkeletonRows />;
  } else if (error) {
    content = (
      <View style={styles.state}>
        <View
          style={[styles.stateIcon, { backgroundColor: theme.errorSurface }]}
        >
          <Ionicons name="cloud-offline-outline" size={26} color={theme.error} />
        </View>
        <ThemedText style={styles.stateTitle}>
          Couldn&apos;t load languages
        </ThemedText>
        <ThemedText style={styles.stateBody} themeColor="textSecondary">
          {error}
        </ThemedText>
        {onRetry ? (
          <PrimaryButton label="Try again" onPress={onRetry} style={styles.retry} />
        ) : null}
      </View>
    );
  } else {
    content = (
      <FlatList<LanguageView>
        data={filtered}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        initialNumToRender={20}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom, Spacing.three) + Spacing.three },
        ]}
        renderItem={({ item }) => (
          <LanguageRow
            language={item}
            selected={item.languageCode === selectedCode}
            onPress={pick}
          />
        )}
        ListEmptyComponent={
          <View style={styles.state}>
            <View
              style={[
                styles.stateIcon,
                { backgroundColor: theme.primarySurface },
              ]}
            >
              <Ionicons name="search" size={24} color={theme.primary} />
            </View>
            <ThemedText style={styles.stateTitle}>
              No languages match “{query.trim()}”
            </ThemedText>
            <ThemedText style={styles.stateBody} themeColor="textSecondary">
              Try a different spelling or a language code.
            </ThemedText>
          </View>
        }
      />
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={close}
    >
      <View style={styles.root}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.backdrop,
            { opacity: backdropOpacity },
          ]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={`Close ${title}`}
          />
        </Animated.View>

        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              height: sheetHeight,
              backgroundColor: theme.backgroundElement,
              borderColor: theme.border,
              transform: [{ translateY }],
            },
          ]}
        >
          {/* Brand-tinted header band so the translate sheet reads as its
              own surface, not a generic bottom sheet. */}
          <View
            {...dragToDismiss.panHandlers}
            style={{ backgroundColor: theme.primarySurface }}
          >
            <View style={styles.handleArea}>
              <View
                style={[
                  styles.handle,
                  { backgroundColor: theme.primaryLight },
                ]}
              />
            </View>
            <View style={styles.header}>
              <View
                style={[
                  styles.headerIcon,
                  { backgroundColor: theme.elevated },
                ]}
              >
                <Ionicons name="language" size={22} color={theme.primary} />
              </View>
              <View style={styles.headerText}>
                <ThemedText style={styles.title} accessibilityRole="header">
                  {title}
                </ThemedText>
                <ThemedText style={styles.subtitle} themeColor="textSecondary">
                  Choose a language
                </ThemedText>
              </View>
              <Pressable
                onPress={close}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={({ pressed }) => [
                  styles.closeButton,
                  { backgroundColor: theme.elevated },
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons name="close" size={18} color={theme.text} />
              </Pressable>
            </View>
          </View>

          <View
            style={[styles.search, { backgroundColor: theme.backgroundSelected }]}
          >
            <Ionicons name="search" size={18} color={theme.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search languages"
              placeholderTextColor={theme.textSecondary}
              accessibilityLabel="Search languages"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              style={[styles.searchInput, { color: theme.text }]}
            />
            {query ? (
              <Pressable
                onPress={() => setQuery("")}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons
                  name="close-circle"
                  size={18}
                  color={theme.textSecondary}
                />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.body}>{content}</View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: { backgroundColor: blackAlpha(0.72) },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: StaticColors.black,
    shadowOpacity: 0.35,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: -10 },
    elevation: 32,
  },
  handleArea: {
    alignItems: "center",
    paddingTop: Spacing.two + 2,
    paddingBottom: Spacing.one,
  },
  handle: { width: 48, height: 6, borderRadius: 3 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1, gap: 2 },
  title: { fontSize: 19, lineHeight: 24, fontWeight: "800", letterSpacing: -0.3 },
  subtitle: { fontSize: 13, lineHeight: 17 },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.6 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    marginHorizontal: Spacing.four,
    marginBottom: Spacing.two,
    paddingHorizontal: Spacing.three,
    minHeight: 48,
    borderRadius: BorderRadius.full,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: Spacing.two },
  body: { flex: 1 },
  listContent: { paddingHorizontal: Spacing.three },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    minHeight: 56,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
    borderRadius: BorderRadius.md,
  },
  codeBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  codeBadgeText: { fontSize: 13, fontWeight: "800", letterSpacing: 0.4 },
  rowName: { flex: 1, fontSize: 16, fontWeight: "600" },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  skeleton: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two },
  skelBadge: { width: 40, height: 40, borderRadius: 20 },
  skelLine: { height: 12, borderRadius: 6 },
  state: {
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.five,
    paddingTop: Spacing.six,
  },
  stateIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.one,
  },
  stateTitle: { fontSize: 16, fontWeight: "700", textAlign: "center" },
  stateBody: { fontSize: 14, lineHeight: 20, textAlign: "center" },
  retry: {
    marginTop: Spacing.two,
    alignSelf: "stretch",
    borderRadius: BorderRadius.md,
  },
});
