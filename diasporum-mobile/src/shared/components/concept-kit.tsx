/**
 * Shared building blocks of the redesigned ("concept") screens:
 *  - RoundIconButton — 44pt circular header action
 *  - LargeTitleHeader — large title, optional subtitle, back button and actions
 *  - SearchPill — rounded search field (or a pressable that opens search)
 *  - FilterChipRow — horizontally scrolling single-select pill filters
 *  - SectionOverline — uppercase group label with an optional trailing link
 *  - Card — raised, rounded surface
 *
 * Colours come from `useTheme()` tokens only.
 */
import React from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Fonts } from "@/constants/theme";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { useTheme } from "@/hooks/use-theme";
import { haptic } from "@/shared/utils/haptics";
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

type IconName = keyof typeof Ionicons.glyphMap;

export function RoundIconButton({
  icon,
  label,
  onPress,
  badge = false,
  variant = "surface",
  size = 44,
  disabled = false,
  color: iconColor,
}: {
  icon: IconName;
  /** Accessibility label (required — the button has no visible text). */
  label: string;
  onPress?: () => void;
  /** Small red dot in the corner (e.g. unread). */
  badge?: boolean;
  /**
   * surface: tinted tile (on white pages); raised: white tile (on the warm
   * `surface` background); brand: violet fill; ghost: no fill; overlay:
   * translucent over media.
   */
  variant?: "surface" | "raised" | "brand" | "ghost" | "overlay";
  size?: number;
  disabled?: boolean;
  /** Overrides the icon colour (e.g. `theme.like` for a filled heart). */
  color?: string;
}) {
  const theme = useTheme();
  const background =
    variant === "brand"
      ? theme.brand
      : variant === "overlay"
        ? theme.mediaScrim
        : variant === "ghost"
          ? "transparent"
          : variant === "raised"
            ? theme.surfaceRaised
            : theme.surface;
  const color =
    iconColor ??
    (variant === "brand" ? theme.textOnBrand : variant === "overlay" ? theme.staticWhite : theme.textPrimary);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.round,
        { width: size, height: size, backgroundColor: background, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
      ]}
    >
      <Ionicons name={icon} size={Math.round(size * 0.48)} color={color} />
      {badge ? <View style={[styles.badgeDot, { backgroundColor: theme.danger, borderColor: theme.canvas }]} /> : null}
    </Pressable>
  );
}

export function LargeTitleHeader({
  title,
  subtitle,
  onBack,
  back = false,
  actions,
  compact = false,
}: {
  title: string;
  subtitle?: string;
  /** Show a back button (uses safeBackOrHome unless onBack is given). */
  back?: boolean;
  onBack?: () => void;
  /** Right-side actions, typically RoundIconButtons. */
  actions?: React.ReactNode;
  /** Smaller (22pt) title for pushed screens. */
  compact?: boolean;
}) {
  const showBack = back || !!onBack;
  return (
    <View style={styles.header}>
      {showBack ? (
        <View style={styles.headerTopRow}>
          <RoundIconButton icon="chevron-back" label="Back" onPress={onBack ?? safeBackOrHome} />
          {compact ? (
            <ThemedText style={[TextStyles.headline, styles.headerCenterTitle]} accessibilityRole="header" numberOfLines={1}>
              {title}
            </ThemedText>
          ) : (
            <View style={styles.flex} />
          )}
          <View style={styles.actions}>{actions}</View>
        </View>
      ) : null}
      {!showBack || !compact ? (
        <View style={styles.titleRow}>
          <View style={styles.flex}>
            <ThemedText style={TextStyles.largeTitle} accessibilityRole="header" numberOfLines={2}>
              {title}
            </ThemedText>
            {subtitle ? (
              <ThemedText style={[TextStyles.secondary, styles.subtitle]} themeColor="textSecondary" numberOfLines={2}>
                {subtitle}
              </ThemedText>
            ) : null}
          </View>
          {!showBack && actions ? <View style={styles.actions}>{actions}</View> : null}
        </View>
      ) : subtitle ? (
        <ThemedText style={[TextStyles.secondary, styles.subtitle]} themeColor="textSecondary">
          {subtitle}
        </ThemedText>
      ) : null}
    </View>
  );
}

export function SearchPill({
  placeholder,
  onPress,
  style,
  ...inputProps
}: {
  placeholder: string;
  /** When given, renders a pressable (no keyboard) that opens a search screen. */
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
} & Omit<TextInputProps, "placeholder" | "style">) {
  const theme = useTheme();
  const shell = [styles.search, { backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle }, style];
  const icon = <Ionicons name="search" size={20} color={theme.textSecondary} />;
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="search" accessibilityLabel={placeholder} style={shell}>
        {icon}
        <ThemedText style={TextStyles.body} themeColor="textMuted" numberOfLines={1}>
          {placeholder}
        </ThemedText>
      </Pressable>
    );
  }
  return (
    <View style={shell}>
      {icon}
      <TextInput
        placeholder={placeholder}
        placeholderTextColor={theme.textMuted}
        accessibilityLabel={placeholder}
        returnKeyType="search"
        autoCorrect={false}
        {...inputProps}
        style={[styles.searchInput, { color: theme.textPrimary }]}
      />
      {inputProps.value ? (
        <Pressable
          onPress={() => inputProps.onChangeText?.("")}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={8}
        >
          <Ionicons name="close-circle" size={18} color={theme.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

export interface FilterChipOption<T extends string> {
  value: T;
  label: string;
  /** Optional count shown after the label (e.g. "Unread · 3"). */
  count?: number;
  icon?: IconName;
}

export function FilterChipRow<T extends string>({
  options,
  value,
  onChange,
  contentInset = Spacing.three,
}: {
  options: FilterChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  contentInset?: number;
}) {
  const theme = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      // A chip tap applies the filter even while the search keyboard is open.
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.chipRow, { paddingHorizontal: contentInset }]}
      accessibilityRole="tablist"
    >
      {options.map((option) => {
        const selected = option.value === value;
        const label = option.count ? `${option.label} · ${option.count}` : option.label;
        return (
          <Pressable
            key={option.value}
            onPress={() => {
              if (!selected) haptic.selection();
              onChange(option.value);
            }}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            style={[
              styles.chip,
              selected
                ? { backgroundColor: theme.inverseBackground, borderColor: theme.inverseBackground }
                : { backgroundColor: theme.canvas, borderColor: theme.borderDefault },
            ]}
          >
            {option.icon ? (
              <Ionicons name={option.icon} size={15} color={selected ? theme.inverseText : theme.textSecondary} />
            ) : null}
            <ThemedText style={TextStyles.labelSmall} themeColor={selected ? "inverseText" : "textPrimary"}>
              {label}
            </ThemedText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function SectionOverline({
  children,
  actionLabel,
  onAction,
}: {
  children: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.overlineRow}>
      <ThemedText style={TextStyles.overline} themeColor="textSecondary" accessibilityRole="header">
        {children.toUpperCase()}
      </ThemedText>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={actionLabel} hitSlop={8}>
          <ThemedText style={TextStyles.labelSmall} themeColor="textBrand">
            {actionLabel}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Section heading in the concept's bold 17pt style, with an optional "See all". */
export function SectionHeading({
  title,
  actionLabel,
  actionAccessibilityLabel = actionLabel,
  onAction,
  compact = false,
}: {
  title: string;
  actionLabel?: string;
  /** When the visible label alone would be unclear, e.g. "See all". */
  actionAccessibilityLabel?: string;
  onAction?: () => void;
  /** Smaller type and less space above. */
  compact?: boolean;
}) {
  return (
    <View style={[styles.headingRow, compact && styles.headingCompact]}>
      <ThemedText style={compact ? TextStyles.name : TextStyles.headline} accessibilityRole="header">
        {title}
      </ThemedText>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionAccessibilityLabel}
          hitSlop={8}
        >
          <ThemedText style={TextStyles.labelSmall} themeColor="textBrand">
            {actionLabel}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Card({
  children,
  style,
  onPress,
  accessibilityLabel,
  elevated = false,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
  /** Adds a soft shadow (Elevation 1). */
  elevated?: boolean;
}) {
  const theme = useTheme();
  const base = [
    styles.card,
    { backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle },
    // iOS clips a view's own shadow under overflow: hidden, so only plain
    // cards clip their children to the rounded corners.
    elevated ? Elevation[1] : styles.clip,
    style,
  ];
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={({ pressed }) => [...base, pressed && { opacity: 0.85 }]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={base}>{children}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  round: { borderRadius: BorderRadius.full, alignItems: "center", justifyContent: "center" },
  badgeDot: {
    position: "absolute",
    top: 8,
    right: 9,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
  },
  header: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.two, gap: Spacing.two },
  headerTopRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  headerCenterTitle: { flex: 1, textAlign: "center" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  subtitle: { marginTop: 2 },
  actions: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, fontFamily: Fonts.regular, fontSize: 15, paddingVertical: 10 },
  chipRow: { gap: Spacing.two, paddingVertical: Spacing.one },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  overlineRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  headingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.two,
  },
  headingCompact: { paddingTop: Spacing.two + Spacing.one },
  card: { borderRadius: BorderRadius.lg, borderWidth: StyleSheet.hairlineWidth },
  clip: { overflow: "hidden" },
});
