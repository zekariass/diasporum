/**
 * OptionSheet — reusable bottom-sheet option picker for form fields whose
 * option list is too long to render inline. Convention across the app:
 * selections with more than INLINE_OPTION_LIMIT options open this sheet
 * instead of rendering a wall of chips/rows. OptionSheetField wraps the
 * sheet in the standard "label + dropdown field" chrome.
 */
import React, { useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { Sheet } from "./sheet";

/** Option lists longer than this open a bottom sheet instead of inline UI. */
export const INLINE_OPTION_LIMIT = 4;

export const needsOptionSheet = (count: number) =>
  count > INLINE_OPTION_LIMIT;

const SEARCH_THRESHOLD = 12;

export interface OptionSheetOption {
  id: string;
  label: string;
  sublabel?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
}

type OptionSheetSingleProps = {
  multi?: false;
  value?: string | null;
  onSelect: (id: string | null) => void;
  /** Row that clears the selection (e.g. "Not specified"); omit to forbid clearing. */
  clearLabel?: string;
  values?: never;
  onChange?: never;
};

type OptionSheetMultiProps = {
  multi: true;
  values: string[];
  onChange: (ids: string[]) => void;
  value?: never;
  onSelect?: never;
  clearLabel?: never;
};

/** Bottom-sheet list of options — radio rows single-select, checkboxes multi. */
export function OptionSheet({
  visible,
  title,
  options,
  onClose,
  searchable,
  searchPlaceholder = "Search…",
  emptyLabel = "Nothing found.",
  ...selection
}: {
  visible: boolean;
  title: string;
  options: OptionSheetOption[];
  onClose: () => void;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyLabel?: string;
} & (OptionSheetSingleProps | OptionSheetMultiProps)) {
  const theme = useTheme();
  const [query, setQuery] = useState("");
  const multi = selection.multi === true;
  const showSearch = searchable ?? options.length > SEARCH_THRESHOLD;
  const selectedIds = useMemo(
    () =>
      new Set(
        multi
          ? (selection.values ?? [])
          : selection.value != null
            ? [selection.value]
            : [],
      ),
    [multi, selection],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? options.filter(
          (option) =>
            option.label.toLowerCase().includes(needle) ||
            option.sublabel?.toLowerCase().includes(needle),
        )
      : options;
  }, [options, query]);

  const close = () => {
    setQuery("");
    onClose();
  };

  const choose = (id: string) => {
    if (multi) {
      selection.onChange(
        selectedIds.has(id)
          ? (selection.values ?? []).filter((item) => item !== id)
          : [...(selection.values ?? []), id],
      );
    } else {
      selection.onSelect(id);
      close();
    }
  };

  const clear = () => {
    if (multi) selection.onChange([]);
    else {
      selection.onSelect(null);
      close();
    }
  };

  return (
    <Sheet
      visible={visible}
      title={title}
      onClose={close}
      footer={
        multi ? (
          <View style={styles.actions}>
            {selection.values.length ? (
              <Pressable
                onPress={clear}
                accessibilityRole="button"
                accessibilityLabel={`Clear all ${title}`}
                style={[styles.actionButton, { borderColor: theme.border }]}
              >
                <ThemedText style={styles.actionLabel}>Clear all</ThemedText>
              </Pressable>
            ) : null}
            <Pressable
              onPress={close}
              accessibilityRole="button"
              accessibilityLabel={`Done ${title}`}
              style={[
                styles.actionButton,
                styles.actionGrow,
                { backgroundColor: BrandColors.primary },
              ]}
            >
              <ThemedText
                style={[styles.actionLabel, { color: BrandColors.white }]}
              >
                Done
              </ThemedText>
            </Pressable>
          </View>
        ) : undefined
      }
    >
      {showSearch ? (
        <View
          style={[
            styles.search,
            {
              borderColor: theme.border,
              backgroundColor: theme.backgroundElement,
            },
          ]}
        >
          <Ionicons name="search" size={15} color={theme.textSecondary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={searchPlaceholder}
            placeholderTextColor={theme.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={`Search ${title}`}
            style={[styles.searchInput, { color: theme.text }]}
          />
        </View>
      ) : null}
      <View>
        {!multi && selection.clearLabel ? (
          <SheetRow
            label={selection.clearLabel}
            muted
            selected={selection.value == null}
            onPress={clear}
          />
        ) : null}
        {filtered.map((option) => (
          <SheetRow
            key={option.id}
            label={option.label}
            sublabel={option.sublabel}
            icon={option.icon}
            multi={multi}
            disabled={option.disabled}
            selected={selectedIds.has(option.id)}
            onPress={() => choose(option.id)}
          />
        ))}
        {!filtered.length ? (
          <ThemedText
            style={styles.empty}
            themeColor="textSecondary"
          >
            {emptyLabel}
          </ThemedText>
        ) : null}
      </View>
    </Sheet>
  );
}

function SheetRow({
  label,
  sublabel,
  icon,
  multi = false,
  muted = false,
  disabled = false,
  selected,
  onPress,
}: {
  label: string;
  sublabel?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  multi?: boolean;
  muted?: boolean;
  disabled?: boolean;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={multi ? "checkbox" : "radio"}
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.border },
        pressed && styles.rowPressed,
        disabled && styles.disabled,
      ]}
    >
      {icon ? (
        <View
          style={[
            styles.rowIcon,
            {
              backgroundColor: selected
                ? theme.primary
                : theme.backgroundElement,
            },
          ]}
        >
          <Ionicons
            name={icon}
            size={16}
            color={selected ? theme.onPrimary : theme.primary}
          />
        </View>
      ) : null}
      <View style={styles.rowCopy}>
        <ThemedText
          style={[
            styles.rowLabel,
            muted && { color: theme.textSecondary },
            selected && { color: theme.primary },
          ]}
        >
          {label}
        </ThemedText>
        {sublabel ? (
          <ThemedText type="small" themeColor="textSecondary">
            {sublabel}
          </ThemedText>
        ) : null}
      </View>
      {multi ? (
        <Ionicons
          name={selected ? "checkbox" : "square-outline"}
          size={22}
          color={selected ? theme.primary : theme.textMuted}
        />
      ) : selected ? (
        <Ionicons name="checkmark-circle" size={20} color={theme.primary} />
      ) : (
        <View style={[styles.rowCircle, { borderColor: theme.border }]} />
      )}
    </Pressable>
  );
}

type FieldSingleProps = {
  multi?: false;
  value: string | null;
  onChange: (value: string | null) => void;
};

type FieldMultiProps = {
  multi: true;
  values: string[];
  onChange: (ids: string[]) => void;
};

/**
 * Label + dropdown-style field that opens an OptionSheet. Use for any option
 * set exceeding INLINE_OPTION_LIMIT — for shorter sets keep the inline UI.
 */
export function OptionSheetField({
  label,
  options,
  placeholder = "Select",
  title,
  required = false,
  clearable,
  clearLabel,
  disabled = false,
  searchable,
  searchPlaceholder,
  hint,
  error,
  inputStyle,
  ...selection
}: {
  label?: string;
  options: OptionSheetOption[];
  placeholder?: string;
  /** Sheet title — defaults to the field label. */
  title?: string;
  required?: boolean;
  /** Single-select only: allow clearing via a clear row. Defaults to !required. */
  clearable?: boolean;
  /** Single-select only: label of the clear row — defaults to "Not specified". */
  clearLabel?: string;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  hint?: string;
  error?: string;
  inputStyle?: StyleProp<ViewStyle>;
} & (FieldSingleProps | FieldMultiProps)) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const multi = selection.multi === true;
  const selectedIds = useMemo(
    () =>
      new Set(
        multi
          ? selection.values
          : selection.value != null
            ? [selection.value]
            : [],
      ),
    [multi, selection],
  );
  const selectedOptions = options.filter((option) =>
    selectedIds.has(option.id),
  );
  const sheetTitle = title ?? label ?? placeholder;
  const canClear = !multi && (clearable ?? !required);

  return (
    <View style={styles.field}>
      {label ? (
        <ThemedText style={styles.label} accessibilityRole="text">
          {label}
          {required ? (
            <ThemedText style={[styles.label, { color: theme.error }]}>
              {" "}
              *
            </ThemedText>
          ) : null}
        </ThemedText>
      ) : null}
      <Pressable
        onPress={() => setOpen(true)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={required ? `${sheetTitle} (required)` : sheetTitle}
        accessibilityValue={
          selectedOptions.length
            ? {
                text: multi
                  ? `${selectedOptions.length} selected`
                  : selectedOptions[0]?.label,
              }
            : undefined
        }
        style={[
          styles.input,
          {
            borderColor: error ? theme.error : theme.border,
            backgroundColor: theme.backgroundElement,
          },
          disabled && styles.disabled,
          inputStyle,
        ]}
      >
        <ThemedText
          style={[
            styles.value,
            !selectedOptions.length && { color: theme.textSecondary },
          ]}
          numberOfLines={1}
        >
          {selectedOptions.length
            ? selectedOptions.map((option) => option.label).join(", ")
            : placeholder}
        </ThemedText>
        {multi && selectedOptions.length ? (
          <View
            style={[
              styles.countBadge,
              { backgroundColor: theme.primarySurface },
            ]}
          >
            <ThemedText style={[styles.countText, { color: theme.primary }]}>
              {selectedOptions.length}
            </ThemedText>
          </View>
        ) : null}
        <Ionicons name="chevron-down" size={16} color={theme.textSecondary} />
      </Pressable>
      {error ? (
        <ThemedText
          style={[styles.hint, { color: theme.error }]}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {error}
        </ThemedText>
      ) : hint ? (
        <ThemedText themeColor="textSecondary" style={styles.hint}>
          {hint}
        </ThemedText>
      ) : null}
      {multi ? (
        <OptionSheet
          visible={open}
          title={sheetTitle}
          options={options}
          multi
          values={selection.values}
          onChange={selection.onChange}
          onClose={() => setOpen(false)}
          searchable={searchable}
          searchPlaceholder={searchPlaceholder}
        />
      ) : (
        <OptionSheet
          visible={open}
          title={sheetTitle}
          options={options}
          value={selection.value}
          onSelect={selection.onChange}
          clearLabel={canClear ? (clearLabel ?? "Not specified") : undefined}
          onClose={() => setOpen(false)}
          searchable={searchable}
          searchPlaceholder={searchPlaceholder}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: Spacing.two },
  label: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
    letterSpacing: 0.1,
  },
  input: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: 12,
    minHeight: 43,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
  },
  disabled: { opacity: 0.5 },
  value: { flex: 1, fontSize: 15 },
  countBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.two,
  },
  countText: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  hint: { fontSize: 12, lineHeight: 17 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    minHeight: 42,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: Spacing.two },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    minHeight: 52,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowPressed: { opacity: 0.7 },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  rowCopy: { flex: 1, gap: 2 },
  rowLabel: { fontSize: 15, fontWeight: "600" },
  rowCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  empty: { textAlign: "center", paddingVertical: Spacing.four },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: Spacing.two,
  },
  actionButton: {
    minHeight: 44,
    minWidth: 96,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
  },
  actionGrow: { flex: 1 },
  actionLabel: { fontSize: 14, lineHeight: 19, fontWeight: "700" },
});
