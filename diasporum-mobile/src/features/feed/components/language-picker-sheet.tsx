/**
 * Language sheet for the post translate action — the composer sheets' look
 * (`ComposerSheet`) with a search field and the member's own languages first:
 * "Your language" (from Settings), "Recent" (last pick), then every other
 * active language. The current choice carries a check.
 */

import React, { memo, useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { LanguageView } from "@/features/communities/types/community-types";
import { ComposerSheet } from "./composer/composer-sheet";

const LanguageRow = memo(function LanguageRow({
  language,
  selected,
  caption,
  onPress,
}: {
  language: LanguageView;
  selected: boolean;
  caption?: string;
  onPress: (language: LanguageView) => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => onPress(language)}
      accessibilityRole="radio"
      accessibilityLabel={language.displayName}
      accessibilityHint={caption}
      accessibilityState={{ checked: selected }}
      style={({ pressed }) => [
        styles.row,
        (selected || pressed) && { backgroundColor: theme.surface },
      ]}
    >
      <View
        style={[
          styles.code,
          { backgroundColor: selected ? theme.brandSubtle : theme.surface },
        ]}
      >
        <ThemedText
          style={[
            TextStyles.labelSmall,
            { color: selected ? theme.textOnBrandSubtle : theme.textSecondary },
          ]}
        >
          {language.languageCode.toUpperCase()}
        </ThemedText>
      </View>
      <View style={styles.flex}>
        <ThemedText style={TextStyles.name} numberOfLines={1}>
          {language.displayName}
        </ThemedText>
        {caption ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            {caption}
          </ThemedText>
        ) : null}
      </View>
      {selected ? (
        <Ionicons name="checkmark" size={22} color={theme.brand} />
      ) : null}
    </Pressable>
  );
});

function SectionLabel({ children }: { children: string }) {
  return (
    <ThemedText
      style={[TextStyles.labelSmall, styles.section]}
      themeColor="textMuted"
      accessibilityRole="header"
    >
      {children}
    </ThemedText>
  );
}

function SkeletonRows() {
  const theme = useTheme();
  return (
    <View accessibilityLabel="Loading languages">
      {Array.from({ length: 6 }, (_, i) => (
        <View key={i} style={styles.row}>
          <View style={[styles.code, { backgroundColor: theme.surface }]} />
          <View
            style={[
              styles.skeletonLine,
              { width: `${40 + ((i * 17) % 35)}%`, backgroundColor: theme.surface },
            ]}
          />
        </View>
      ))}
    </View>
  );
}

function Notice({
  icon,
  title,
  body,
  action,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.notice}>
      <View style={[styles.noticeIcon, { backgroundColor: theme.surface }]}>
        <Ionicons name={icon} size={24} color={theme.textSecondary} />
      </View>
      <ThemedText style={[TextStyles.headline, styles.center]}>{title}</ThemedText>
      <ThemedText
        style={[TextStyles.secondary, styles.center]}
        themeColor="textSecondary"
      >
        {body}
      </ThemedText>
      {action}
    </View>
  );
}

export function LanguagePickerSheet({
  visible,
  title = "Translate to",
  languages,
  selectedCode,
  preferredCode = null,
  onSelect,
  onClose,
  loading = false,
  error = null,
  onRetry,
}: {
  visible: boolean;
  title?: string;
  languages: readonly LanguageView[];
  /** Language the post is currently translated into (checked). */
  selectedCode: string | null;
  /** The member's language from Settings — listed first. */
  preferredCode?: string | null;
  onSelect: (language: LanguageView) => void;
  onClose: () => void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const theme = useTheme();
  const { height } = useWindowDimensions();
  const [query, setQuery] = useState("");

  const close = () => {
    setQuery("");
    onClose();
  };
  const pick = (language: LanguageView) => {
    onSelect(language);
    close();
  };

  const sorted = useMemo(
    () =>
      [...languages].sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [languages],
  );

  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () =>
      q
        ? sorted.filter(
            (l) =>
              l.displayName.toLowerCase().includes(q) ||
              l.languageCode.toLowerCase().startsWith(q),
          )
        : [],
    [sorted, q],
  );

  const mine = preferredCode
    ? sorted.find((l) => l.languageCode === preferredCode)
    : undefined;
  const recent =
    selectedCode && selectedCode !== preferredCode
      ? sorted.find((l) => l.languageCode === selectedCode)
      : undefined;
  const rest = sorted.filter((l) => l !== mine && l !== recent);

  const renderRow = (l: LanguageView, caption?: string) => (
    <LanguageRow
      key={l.id}
      language={l}
      selected={l.languageCode === selectedCode}
      caption={caption}
      onPress={pick}
    />
  );

  let content: React.ReactNode;
  if (loading) {
    content = <SkeletonRows />;
  } else if (error) {
    content = (
      <Notice
        icon="cloud-offline-outline"
        title="Couldn’t load languages"
        body={error}
        action={
          onRetry ? (
            <PrimaryButton
              label="Try again"
              onPress={onRetry}
              style={styles.retry}
            />
          ) : undefined
        }
      />
    );
  } else if (q) {
    content =
      matches.length > 0 ? (
        matches.map((l) => renderRow(l))
      ) : (
        <Notice
          icon="search"
          title={`No languages match “${query.trim()}”`}
          body="Try a different spelling or a language code."
        />
      );
  } else {
    content = (
      <>
        {mine ? (
          <>
            <SectionLabel>Your language</SectionLabel>
            {renderRow(mine, "From your settings")}
          </>
        ) : null}
        {recent ? (
          <>
            <SectionLabel>Recent</SectionLabel>
            {renderRow(recent)}
          </>
        ) : null}
        {mine || recent ? <SectionLabel>All languages</SectionLabel> : null}
        {rest.map((l) => renderRow(l))}
      </>
    );
  }

  return (
    <ComposerSheet
      visible={visible}
      title={title}
      subtitle="Choose a language for this post."
      onClose={close}
    >
      {/* A steady height so the sheet doesn't jump while filtering. */}
      <View style={{ minHeight: height * 0.5 }}>
        <View style={[styles.search, { backgroundColor: theme.surface }]}>
          <Ionicons name="search" size={18} color={theme.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search languages"
            placeholderTextColor={theme.textMuted}
            accessibilityLabel="Search languages"
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            style={[styles.searchInput, { color: theme.textPrimary }]}
          />
          {query ? (
            <Pressable
              onPress={() => setQuery("")}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={theme.textMuted} />
            </Pressable>
          ) : null}
        </View>
        {content}
      </View>
    </ComposerSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: "center" },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    marginHorizontal: 8,
    marginBottom: 4,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.full,
  },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 8 },
  section: { paddingHorizontal: 12, paddingTop: 14, paddingBottom: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: BorderRadius.lg,
  },
  code: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  skeletonLine: { height: 12, borderRadius: 6 },
  notice: {
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 32,
    paddingTop: 40,
  },
  noticeIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  retry: { marginTop: 8, alignSelf: "stretch" },
});
