/** The composer's choosers: category, what to add, tags, a button and a link. */
import React, { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import type { ThemeTokens } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { CATEGORY_ICON, categoryAccent } from "@/shared/components/social/category-badge";
import { BorderRadius } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { CategoryView, TagView } from "../../types/feed-types";
import { MAX_TAGS, normalizeTag } from "../../utils/hashtags";
import { ComposerSheet } from "./composer-sheet";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

/** Icon and colours a category is drawn with, matching its badge in the feed. */
export function categoryLook(theme: ThemeTokens, name: string) {
  const accent = categoryAccent(name);
  return {
    icon: CATEGORY_ICON[accent],
    color: theme[`category${accent}` as keyof ThemeTokens],
    tint: theme[`category${accent}Subtle` as keyof ThemeTokens],
  };
}

export function CategorySheet({
  visible,
  categories,
  selectedId,
  onSelect,
  onClose,
}: {
  visible: boolean;
  categories: readonly CategoryView[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  return (
    <ComposerSheet
      visible={visible}
      title="Category"
      subtitle={categories.length === 0 ? "No categories to choose from yet." : undefined}
      onClose={onClose}>
      {categories.map((category) => {
        const selected = category.id === selectedId;
        const look = categoryLook(theme, category.name);
        return (
          <Pressable
            key={category.id}
            onPress={() => {
              onSelect(category.id);
              onClose();
            }}
            accessibilityRole="radio"
            accessibilityLabel={category.name}
            accessibilityState={{ checked: selected }}
            style={({ pressed }) => [
              styles.row,
              (selected || pressed) && { backgroundColor: theme.surface },
            ]}>
            <View style={[styles.disc, { backgroundColor: look.tint }]}>
              <Ionicons name={look.icon} size={20} color={look.color} />
            </View>
            <ThemedText style={[TextStyles.postBodyFocus, styles.flex]}>{category.name}</ThemedText>
            {selected ? <Ionicons name="checkmark" size={22} color={theme.brand} /> : null}
          </Pressable>
        );
      })}
    </ComposerSheet>
  );
}

export interface AddOption {
  /** Also the accessibility label. */
  label: string;
  title: string;
  icon: IconName;
  disabled?: boolean;
  run: () => void;
}

export function AddSheet({
  visible,
  options,
  onClose,
}: {
  visible: boolean;
  options: readonly AddOption[];
  onClose: () => void;
}) {
  const theme = useTheme();
  return (
    <ComposerSheet visible={visible} title="Add to your post" onClose={onClose}>
      <View style={styles.grid}>
        {options.map((option, index) => (
          <Pressable
            key={option.label}
            onPress={() => {
              onClose();
              // A system picker cannot open over a sheet that is still closing.
              setTimeout(option.run, 300);
            }}
            disabled={option.disabled}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ disabled: !!option.disabled }}
            style={({ pressed }) => [styles.tile, (pressed || option.disabled) && styles.dim]}>
            <View style={[styles.tileIcon, { backgroundColor: index % 2 ? theme.surface : theme.brandSubtle }]}>
              <Ionicons name={option.icon} size={26} color={theme.brand} />
            </View>
            <ThemedText style={[TextStyles.caption, styles.tileText]} themeColor="textSecondary">
              {option.title}
            </ThemedText>
          </Pressable>
        ))}
      </View>
    </ComposerSheet>
  );
}

export function TagsSheet({
  visible,
  tags,
  input,
  suggestions,
  onInput,
  onAdd,
  onRemove,
  onClose,
}: {
  visible: boolean;
  tags: readonly string[];
  input: string;
  suggestions: readonly TagView[];
  onInput: (text: string) => void;
  onAdd: (raw: string) => void;
  onRemove: (tag: string) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const key = normalizeTag(input);
  const canAdd = key !== null && tags.length < MAX_TAGS && !tags.some((t) => normalizeTag(t) === key);
  return (
    <ComposerSheet
      visible={visible}
      title="Hashtags"
      subtitle={`Help people find your post. Up to ${MAX_TAGS}.`}
      onClose={onClose}
      footer={<PrimaryButton label="Done" onPress={onClose} />}>
      <View style={[styles.field, { backgroundColor: theme.surface }]}>
        <ThemedText style={[TextStyles.name, { color: theme.textBrand }]}>#</ThemedText>
        <TextInput
          style={[styles.input, { color: theme.textPrimary }]}
          placeholder="Add a tag"
          placeholderTextColor={theme.textMuted}
          value={input}
          onChangeText={(text) => onInput(text.replace(/^#+/, ""))}
          onSubmitEditing={() => onAdd(input)}
          returnKeyType="done"
          autoCapitalize="none"
          maxLength={60}
          accessibilityLabel="Tag input"
        />
        <Pressable
          onPress={() => onAdd(input)}
          disabled={!canAdd}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Add tag"
          accessibilityState={{ disabled: !canAdd }}
          style={!canAdd && styles.dim}>
          <ThemedText style={[TextStyles.labelSmall, { color: theme.textBrand }]}>Add</ThemedText>
        </Pressable>
      </View>
      {suggestions.map((suggestion) => (
        <Pressable
          key={suggestion.tagKey}
          onPress={() => onAdd(suggestion.displayName)}
          accessibilityRole="button"
          accessibilityLabel={`Use tag ${suggestion.displayName}`}
          style={({ pressed }) => [styles.suggestion, pressed && { backgroundColor: theme.surface }]}>
          <ThemedText style={[TextStyles.body, styles.flex]}>#{suggestion.displayName}</ThemedText>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            {suggestion.postCount} posts
          </ThemedText>
        </Pressable>
      ))}
      <TagChips tags={tags} onRemove={onRemove} />
    </ComposerSheet>
  );
}

export function TagChips({ tags, onRemove }: { tags: readonly string[]; onRemove: (tag: string) => void }) {
  const theme = useTheme();
  if (tags.length === 0) return null;
  return (
    <View style={styles.chips}>
      {tags.map((tag) => (
        <Pressable
          key={tag}
          onPress={() => onRemove(tag)}
          accessibilityRole="button"
          accessibilityLabel={`Remove tag ${tag}`}
          style={[styles.chip, { backgroundColor: theme.brandSubtle }]}>
          <ThemedText style={[TextStyles.labelSmall, { color: theme.textBrand }]}>#{tag}</ThemedText>
          <Ionicons name="close" size={14} color={theme.textBrand} />
        </Pressable>
      ))}
    </View>
  );
}

/** Two fields and a save button, used for both the post's button and an inline link. */
function PairSheet({
  title,
  subtitle,
  fields,
  initial,
  action,
  validate,
  onSave,
  onRemove,
  onClose,
}: {
  title: string;
  subtitle: string;
  fields: readonly [{ label: string; placeholder: string }, { label: string; placeholder: string }];
  initial: readonly [string, string];
  action: string;
  validate: (first: string, second: string) => string | null;
  onSave: (first: string, second: string) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const [values, setValues] = useState<[string, string]>([initial[0], initial[1]]);
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const problem = validate(values[0].trim(), values[1].trim());
    if (problem) {
      setError(problem);
      return;
    }
    onSave(values[0].trim(), values[1].trim());
    onClose();
  };

  return (
    <ComposerSheet
      visible
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        <View style={styles.actions}>
          <PrimaryButton label={action} onPress={save} />
          {onRemove ? (
            <PrimaryButton
              label="Remove button"
              variant="ghost"
              onPress={() => {
                onRemove();
                onClose();
              }}
            />
          ) : null}
        </View>
      }>
      {fields.map((field, index) => (
        <View key={field.label} style={[styles.field, { backgroundColor: theme.surface }]}>
          <TextInput
            style={[styles.input, { color: theme.textPrimary }]}
            placeholder={field.placeholder}
            placeholderTextColor={theme.textMuted}
            value={values[index]}
            onChangeText={(text) => {
              setError(null);
              setValues((current) => (index === 0 ? [text, current[1]] : [current[0], text]));
            }}
            maxLength={index === 0 ? 60 : 2000}
            autoCapitalize={index === 0 ? "sentences" : "none"}
            autoCorrect={index === 0}
            keyboardType={index === 0 ? "default" : "url"}
            autoFocus={index === 0}
            accessibilityLabel={field.label}
          />
        </View>
      ))}
      {error ? (
        <ThemedText style={[TextStyles.caption, styles.error, { color: theme.danger }]} accessibilityRole="alert">
          {error}
        </ThemedText>
      ) : null}
    </ComposerSheet>
  );
}

export function ButtonLinkSheet({
  label,
  url,
  onSave,
  onClose,
}: {
  label: string;
  url: string;
  onSave: (label: string, url: string) => void;
  onClose: () => void;
}) {
  return (
    <PairSheet
      title="Button link"
      subtitle="Adds a button under your post."
      fields={[
        { label: "Call-to-action button label", placeholder: "Button label, e.g. Learn more" },
        { label: "Call-to-action button link", placeholder: "https://example.com" },
      ]}
      initial={[label, url]}
      action="Save button"
      validate={(first, second) =>
        !first || !second
          ? "Add both a button label and a link."
          : !/^https?:\/\//i.test(second)
            ? "Button link must start with http:// or https://."
            : null
      }
      onSave={onSave}
      onRemove={label || url ? () => onSave("", "") : undefined}
      onClose={onClose}
    />
  );
}

export function InlineLinkSheet({
  text,
  onSave,
  onClose,
}: {
  text: string;
  onSave: (text: string, url: string) => void;
  onClose: () => void;
}) {
  return (
    <PairSheet
      title="Add a link"
      subtitle="The text readers tap, and where it goes."
      fields={[
        { label: "Link text", placeholder: "Text to show" },
        { label: "Link address", placeholder: "example.com" },
      ]}
      initial={[text, ""]}
      action="Insert link"
      validate={(_, second) => (/^[^\s]+\.[^\s]+$/.test(second) ? null : "Enter a web address.")}
      onSave={onSave}
      onClose={onClose}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dim: { opacity: 0.45 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 60,
    paddingHorizontal: 12,
    borderRadius: BorderRadius.lg,
  },
  disc: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 16, paddingBottom: 8 },
  tile: { width: "25%", alignItems: "center", gap: 8 },
  tileIcon: { width: 64, height: 64, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  tileText: { textAlign: "center" },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 52,
    marginHorizontal: 8,
    marginBottom: 6,
    paddingHorizontal: 16,
    borderRadius: BorderRadius.lg - 2,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 10 },
  suggestion: { flexDirection: "row", alignItems: "center", minHeight: 44, paddingHorizontal: 16, borderRadius: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 8, paddingVertical: 4 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, minHeight: 32, borderRadius: 999 },
  error: { paddingHorizontal: 12 },
  actions: { gap: 4 },
});
