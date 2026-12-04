/**
 * Business Directory UI kit — theme-aware primitives used by every directory
 * screen (light + dark via useTheme tokens): headers, cards, status badges,
 * chips, buttons, fields, notices and list states. Visual language mirrors
 * the Service Marketplace kit; colours never come from BrandColors except
 * white text on a brand fill.
 *
 * The original exports (DirectoryHeader, DirectoryField, DirectoryInput,
 * DirectoryChip, DirectoryMessage, DirectoryEmpty) keep their props; new
 * behaviour is opt-in through optional props.
 */
import React, { type ComponentProps } from "react";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type ReturnKeyTypeOptions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { type ThemeTokens, StaticColors } from '@/constants/theme';
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { StateView, usePulse } from "@/shared/components/screen-states";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import {
  statusLabel,
  statusTone,
  type DirectoryTone,
} from "../utils/directory-format";

export type DirectoryIconName = ComponentProps<typeof Ionicons>["name"];
type Theme = ThemeTokens;

/** Side gutter used by every directory screen. */
export const DIRECTORY_GUTTER = Spacing.three;

/** Soft elevation for default cards — quiet, kept under the accent surfaces. */
export const cardShadow: ViewStyle = {
  shadowColor: StaticColors.black,
  shadowOffset: { width: 0, height: 3 },
  shadowOpacity: 0.05,
  shadowRadius: 12,
  elevation: 2,
};

// ------------------------------------------------------------------ colours

/**
 * Filled brand colour that keeps white text readable in both schemes
 * (the dark palette's `primary` is too pale for white text).
 */
export function useBrandFill(): string {
  const theme = useTheme();
  const scheme = useColorScheme();
  return scheme === "dark" ? theme.primaryDark : theme.primary;
}

export function toneColors(tone: DirectoryTone, theme: Theme): { fg: string; bg: string } {
  switch (tone) {
    case "success":
      return { fg: theme.success, bg: theme.successSurface };
    case "info":
      return { fg: theme.info, bg: theme.infoSurface };
    case "warning":
      return { fg: theme.warning, bg: theme.warningSurface };
    case "error":
      return { fg: theme.error, bg: theme.errorSurface };
    case "neutral":
      return { fg: theme.textSecondary, bg: theme.backgroundSelected };
    default:
      return { fg: theme.primary, bg: theme.primarySurface };
  }
}

// ------------------------------------------------------------------ header

/** Round icon button used in headers and cards, with an optional count dot. */
export function IconButton({
  icon,
  label,
  onPress,
  color,
  background,
  size = 40,
  badge,
  disabled = false,
}: {
  icon: DirectoryIconName;
  label: string;
  onPress: () => void;
  color?: string;
  background?: string;
  size?: number;
  badge?: number;
  disabled?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const fill = useBrandFill();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label} (${badge} active)` : label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [
        styles.iconButton,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: background ?? theme.backgroundElement,
          opacity: disabled ? 0.45 : 1,
        },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={Math.round(size * 0.5)} color={color ?? theme.text} />
      {badge ? (
        <View style={[styles.iconBadge, { backgroundColor: fill, borderColor: theme.background }]}>
          <ThemedText style={styles.iconBadgeText}>{badge > 9 ? "9+" : badge}</ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

export function DirectoryHeader({
  title,
  subtitle,
  back = true,
  onBack,
  action,
  leading,
}: {
  title: string;
  subtitle?: string;
  back?: boolean;
  onBack?: () => void;
  /** Trailing element(s). */
  action?: React.ReactNode;
  /** Replaces the back button (e.g. the navigation-drawer button). */
  leading?: React.ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const router = useRouter();
  const goBack =
    onBack ??
    (() => {
      if (typeof router.canGoBack === "function" && !router.canGoBack()) {
        router.replace("/(app)/businesses" as never);
      } else {
        router.back();
      }
    });
  return (
    <View style={[styles.header, { borderBottomColor: theme.border }]}>
      {leading ??
        (back ? <IconButton icon="chevron-back" label="Go back" onPress={goBack} /> : null)}
      <View style={styles.headerText}>
        <ThemedText style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
          {title}
        </ThemedText>
        {subtitle ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      {action ? <View style={styles.headerAction}>{action}</View> : null}
    </View>
  );
}

/** In-content heading with optional detail and trailing action. */
export function SectionTitle({
  title,
  detail,
  actionLabel,
  onAction,
}: {
  title: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={styles.sectionTitleRow}>
      <View style={styles.flex}>
        <ThemedText style={styles.sectionTitle} accessibilityRole="header">
          {title}
        </ThemedText>
        {detail ? (
          <ThemedText type="small" themeColor="textSecondary">
            {detail}
          </ThemedText>
        ) : null}
      </View>
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" accessibilityLabel={actionLabel} onPress={onAction} hitSlop={8}>
          <ThemedText type="smallBold" style={{ color: theme.primary }}>
            {actionLabel}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------------ surfaces

export function Card({
  children,
  style,
  tone,
  onPress,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Tinted surface instead of the bordered default. */
  tone?: DirectoryTone | "muted";
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const surface =
    tone === "muted"
      ? { backgroundColor: theme.backgroundElement, borderColor: theme.backgroundElement }
      : tone
        ? (() => {
            const colors = toneColors(tone, theme);
            return { backgroundColor: colors.bg, borderColor: colors.bg };
          })()
        : { backgroundColor: theme.elevated, borderColor: theme.border, ...cardShadow };
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={({ pressed }) => [styles.card, surface, pressed && styles.pressedCard, style]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, surface, style]}>{children}</View>;
}

/** Icon + title row at the top of a section card. */
export function CardHeader({
  icon,
  title,
  detail,
  right,
}: {
  icon?: DirectoryIconName;
  title: string;
  detail?: string | null;
  right?: React.ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={styles.cardHeader}>
      {icon ? (
        <View style={[styles.cardHeaderIcon, { backgroundColor: theme.primarySurface }]}>
          <Ionicons name={icon} size={18} color={theme.primary} />
        </View>
      ) : null}
      <View style={styles.flexGap}>
        <ThemedText style={styles.cardTitle} accessibilityRole="header">
          {title}
        </ThemedText>
        {detail ? (
          <ThemedText type="small" themeColor="textSecondary">
            {detail}
          </ThemedText>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function Divider() {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return <View style={[styles.divider, { backgroundColor: theme.border }]} />;
}

export function StatusBadge({
  status,
  label,
  tone,
  icon,
}: {
  status: string;
  label?: string;
  tone?: DirectoryTone;
  icon?: DirectoryIconName;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const { fg, bg } = toneColors(tone ?? statusTone(status), theme);
  const text = label ?? statusLabel(status);
  return (
    <View style={[styles.badge, { backgroundColor: bg }]} accessibilityLabel={text}>
      {icon ? <Ionicons name={icon} size={12} color={fg} /> : null}
      <ThemedText style={[styles.badgeText, { color: fg }]} numberOfLines={1}>
        {text}
      </ThemedText>
    </View>
  );
}

/** Small icon + text meta item ("2.4 km away", "Berlin"). */
export function MetaItem({
  icon,
  label,
  color,
}: {
  icon: DirectoryIconName;
  label: string;
  color?: string;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={styles.metaItem}>
      <Ionicons name={icon} size={14} color={color ?? theme.textSecondary} />
      <ThemedText style={[styles.metaText, { color: color ?? theme.textSecondary }]} numberOfLines={1}>
        {label}
      </ThemedText>
    </View>
  );
}

// ------------------------------------------------------------------ chips

export function DirectoryChip({
  label,
  active = false,
  onPress,
  icon,
  iconColor,
  count,
  disabled = false,
  accessibilityLabel,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  icon?: DirectoryIconName;
  /** Tint for the icon while inactive (active chips keep the brand fg). */
  iconColor?: string;
  /** Small count shown after the label (e.g. active filters). */
  count?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const fill = useBrandFill();
  const fg = active ? theme.textOnBrand : theme.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: active, disabled }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: active ? fill : theme.backgroundElement,
          borderColor: active ? fill : theme.border,
          opacity: disabled ? 0.45 : 1,
        },
        pressed && styles.pressed,
      ]}
    >
      {icon ? (
        <Ionicons name={icon} size={15} color={active || !iconColor ? fg : iconColor} />
      ) : null}
      <ThemedText style={[styles.chipText, { color: fg }]} numberOfLines={1}>
        {label}
      </ThemedText>
      {count ? (
        <View
          style={[
            styles.chipCount,
            { backgroundColor: active ? theme.textOnBrand : fill },
          ]}
        >
          <ThemedText style={[styles.chipCountText, { color: active ? fill : theme.textOnBrand }]}>
            {count}
          </ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

/** Horizontally scrolling chip row with screen gutters. */
export function ChipRow({ children }: { children: React.ReactNode }) {
  const styles = useThemedStyles(createStyles);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chipRow}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

/** Wrapping group of chips inside padded content. */
export function ChipWrap({ children }: { children: React.ReactNode }) {
  const styles = useThemedStyles(createStyles);
  return <View style={styles.chipWrap}>{children}</View>;
}

// ------------------------------------------------------------------ buttons

export type DirectoryButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger";

/** Theme-aware button with loading + disabled states (prevents double taps). */
export function DirectoryButton({
  label,
  onPress,
  variant = "primary",
  icon,
  loading = false,
  disabled = false,
  size = "md",
  style,
  accessibilityLabel,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  variant?: DirectoryButtonVariant;
  icon?: DirectoryIconName;
  loading?: boolean;
  disabled?: boolean;
  size?: "md" | "sm";
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const fill = useBrandFill();
  const palette: Record<DirectoryButtonVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: fill, fg: theme.textOnBrand, border: fill },
    secondary: { bg: theme.primarySurface, fg: theme.primary, border: theme.primarySurface },
    outline: { bg: "transparent", fg: theme.text, border: theme.border },
    ghost: { bg: "transparent", fg: theme.primary, border: "transparent" },
    danger: { bg: theme.errorSurface, fg: theme.error, border: theme.errorSurface },
  };
  const c = palette[variant];
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        size === "sm" ? styles.buttonSm : null,
        { backgroundColor: c.bg, borderColor: c.border },
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={c.fg} accessibilityLabel={`${label}, loading`} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={size === "sm" ? 16 : 18} color={c.fg} /> : null}
          <ThemedText
            style={[styles.buttonText, size === "sm" && styles.buttonTextSm, { color: c.fg }]}
            numberOfLines={1}
          >
            {label}
          </ThemedText>
        </>
      )}
    </Pressable>
  );
}

/** Buttons side by side, each taking equal width; wraps on narrow screens. */
export function ButtonRow({ children }: { children: React.ReactNode }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.buttonRow}>
      {React.Children.map(children, (child) =>
        child ? <View style={styles.buttonRowItem}>{child}</View> : null,
      )}
    </View>
  );
}

/** Sticky bottom bar for a screen's primary action (adds the bottom inset). */
export function BottomActionBar({ children }: { children: React.ReactNode }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.bottomBar,
        {
          backgroundColor: theme.background,
          borderTopColor: theme.border,
          paddingBottom: Math.max(insets.bottom, Spacing.three),
        },
      ]}
    >
      {children}
    </View>
  );
}

// ------------------------------------------------------------------ fields

export function DirectoryField({
  label,
  children,
  hint,
  error,
  required = false,
  counter,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string | null;
  error?: string | null;
  required?: boolean;
  /** e.g. "120 / 180" */
  counter?: string;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <ThemedText style={styles.label}>
          {label}
          {required ? <ThemedText style={[styles.label, { color: theme.error }]}> *</ThemedText> : null}
        </ThemedText>
        {counter ? (
          <ThemedText style={styles.hint} themeColor="textMuted">
            {counter}
          </ThemedText>
        ) : null}
      </View>
      {children}
      {error ? (
        <View style={styles.errorRow} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle" size={14} color={theme.error} />
          <ThemedText style={[styles.hint, styles.flex, { color: theme.error }]}>{error}</ThemedText>
        </View>
      ) : hint ? (
        <ThemedText style={styles.hint} themeColor="textSecondary">
          {hint}
        </ThemedText>
      ) : null}
    </View>
  );
}

export function DirectoryInput({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  keyboardType = "default",
  autoCapitalize = "sentences",
  maxLength,
  error = false,
  onBlur,
  editable = true,
  returnKeyType,
  onSubmitEditing,
  autoComplete,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  maxLength?: number;
  /** Highlights the border (the message itself comes from DirectoryField). */
  error?: boolean;
  onBlur?: () => void;
  editable?: boolean;
  returnKeyType?: ReturnKeyTypeOptions;
  onSubmitEditing?: () => void;
  autoComplete?: ComponentProps<typeof TextInput>["autoComplete"];
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      onBlur={onBlur}
      placeholder={placeholder}
      placeholderTextColor={theme.textMuted}
      accessibilityLabel={label}
      accessibilityState={{ disabled: !editable }}
      multiline={multiline}
      keyboardType={keyboardType}
      autoCapitalize={autoCapitalize}
      autoCorrect={autoCapitalize !== "none"}
      autoComplete={autoComplete}
      maxLength={maxLength}
      editable={editable}
      returnKeyType={returnKeyType}
      onSubmitEditing={onSubmitEditing}
      style={[
        styles.input,
        {
          color: theme.text,
          borderColor: error ? theme.error : theme.border,
          backgroundColor: theme.backgroundElement,
          opacity: editable ? 1 : 0.6,
        },
        multiline && styles.multiline,
      ]}
    />
  );
}

/** Label + input + inline error/hint in one. */
export function TextField({
  label,
  hint,
  error,
  required,
  showCount = false,
  ...input
}: Omit<ComponentProps<typeof DirectoryInput>, "error"> & {
  hint?: string | null;
  error?: string | null;
  required?: boolean;
  /** Shows "used / max" when maxLength is set. */
  showCount?: boolean;
}) {
  return (
    <DirectoryField
      label={label}
      hint={hint}
      error={error}
      required={required}
      counter={
        showCount && input.maxLength
          ? `${input.value.length.toLocaleString("en")} / ${input.maxLength.toLocaleString("en")}`
          : undefined
      }
    >
      <DirectoryInput label={label} {...input} error={Boolean(error)} />
    </DirectoryField>
  );
}

export function SearchBar({
  value,
  onChange,
  placeholder = "Search…",
  accessibilityLabel,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  accessibilityLabel?: string;
  onSubmit?: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={[styles.searchBar, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <Ionicons name="search" size={18} color={theme.textSecondary} />
      <TextInput
        accessibilityLabel={accessibilityLabel ?? placeholder}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={theme.textMuted}
        style={[styles.searchInput, { color: theme.text }]}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChange("")} hitSlop={8}>
          <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Labelled on/off row backed by the platform switch. */
export function SwitchRow({
  label,
  detail,
  value,
  onValueChange,
  disabled = false,
}: {
  label: string;
  detail?: string | null;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const fill = useBrandFill();
  return (
    <View style={[styles.switchRow, disabled && styles.disabled]}>
      <View style={styles.flexGap}>
        <ThemedText type="smallBold">{label}</ThemedText>
        {detail ? (
          <ThemedText style={styles.hint} themeColor="textSecondary">
            {detail}
          </ThemedText>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: theme.backgroundSelected, true: fill }}
        thumbColor={theme.staticWhite}
        ios_backgroundColor={theme.backgroundSelected}
      />
    </View>
  );
}

// ------------------------------------------------------------------ rows

export function ActionRow({
  icon,
  label,
  detail,
  danger,
  onPress,
  disabled,
  loading,
  trailingIcon = "chevron-forward",
}: {
  icon: DirectoryIconName;
  label: string;
  detail?: string | null;
  danger?: boolean;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  trailingIcon?: DirectoryIconName | null;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const color = danger ? theme.error : theme.text;
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={detail ?? undefined}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionRow,
        pressed ? { backgroundColor: theme.backgroundElement } : null,
        isDisabled ? styles.disabled : null,
      ]}
    >
      <View style={[styles.actionIcon, { backgroundColor: danger ? theme.errorSurface : theme.primarySurface }]}>
        <Ionicons name={icon} size={18} color={danger ? theme.error : theme.primary} />
      </View>
      <View style={styles.flexGap}>
        <ThemedText type="smallBold" style={{ color }} numberOfLines={2}>
          {label}
        </ThemedText>
        {detail ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
            {detail}
          </ThemedText>
        ) : null}
      </View>
      {loading ? (
        <ActivityIndicator size="small" color={theme.textSecondary} />
      ) : trailingIcon ? (
        <Ionicons name={trailingIcon} size={16} color={theme.textSecondary} />
      ) : null}
    </Pressable>
  );
}

export function RatingStars({ rating, size = 14 }: { rating: number; size?: number }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={styles.stars} accessible accessibilityLabel={`${rating.toFixed(1)} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Ionicons
          key={star}
          name={
            rating >= star ? "star" : rating >= star - 0.5 ? "star-half" : "star-outline"
          }
          size={size}
          color={theme.warning}
        />
      ))}
    </View>
  );
}

/** Tappable 1–5 star input. */
export function StarPicker({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={styles.starPicker} accessibilityLabel={`Rating ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Pressable
          key={star}
          onPress={() => onChange(star)}
          accessibilityRole="button"
          accessibilityLabel={`${star} star rating`}
          accessibilityState={{ selected: star === value }}
          hitSlop={4}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Ionicons name={star <= value ? "star" : "star-outline"} size={34} color={theme.warning} />
        </Pressable>
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ notices

/** Tinted callout with icon, title, body, an inline action and dismiss. */
export function Notice({
  tone = "neutral",
  icon,
  title,
  body,
  actionLabel,
  onAction,
  onDismiss,
  children,
}: {
  tone?: DirectoryTone;
  icon?: DirectoryIconName;
  title?: string;
  body?: string | null;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
  children?: React.ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const colors =
    tone === "neutral" ? { fg: theme.textSecondary, bg: theme.backgroundElement } : toneColors(tone, theme);
  const defaultIcon: DirectoryIconName =
    tone === "error"
      ? "alert-circle-outline"
      : tone === "warning"
        ? "warning-outline"
        : tone === "success"
          ? "checkmark-circle-outline"
          : "information-circle-outline";
  return (
    <View
      style={[styles.notice, { backgroundColor: colors.bg }]}
      accessibilityRole={tone === "error" ? "alert" : undefined}
      accessibilityLiveRegion={tone === "error" || tone === "success" ? "polite" : undefined}
    >
      <Ionicons name={icon ?? defaultIcon} size={20} color={colors.fg} />
      <View style={styles.flexGap}>
        {title ? <ThemedText type="smallBold">{title}</ThemedText> : null}
        {body ? (
          <ThemedText type="small" themeColor={title ? "textSecondary" : "text"}>
            {body}
          </ThemedText>
        ) : null}
        {children}
        {actionLabel && onAction ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            onPress={onAction}
            hitSlop={8}
            style={styles.noticeAction}
          >
            <ThemedText type="smallBold" style={{ color: theme.primary }}>
              {actionLabel}
            </ThemedText>
            <Ionicons name="arrow-forward" size={14} color={theme.primary} />
          </Pressable>
        ) : null}
      </View>
      {onDismiss ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss message" onPress={onDismiss} hitSlop={10}>
          <Ionicons name="close" size={18} color={theme.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

export interface Feedback {
  tone: "success" | "error" | "info";
  message: string;
}

/** Dismissible success/error banner pinned under a screen header. */
export function FeedbackBanner({
  feedback,
  onDismiss,
}: {
  feedback: Feedback | null;
  onDismiss: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  if (!feedback) return null;
  return (
    <View style={styles.banner}>
      <Notice tone={feedback.tone} body={feedback.message} onDismiss={onDismiss} />
    </View>
  );
}

/** Plain status line (kept for existing callers). */
export function DirectoryMessage({ children, error = false }: { children: string; error?: boolean }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <ThemedText
      style={[styles.message, { color: error ? theme.error : theme.textSecondary }]}
      accessibilityRole={error ? "alert" : undefined}
    >
      {children}
    </ThemedText>
  );
}

// ------------------------------------------------------------------ states

/** Centred empty state with optional primary / secondary actions. */
export function EmptyState({
  icon = "storefront-outline",
  title,
  hint,
  actionLabel,
  actionIcon,
  onAction,
  secondaryLabel,
  onSecondary,
  compact = false,
}: {
  icon?: DirectoryIconName;
  title: string;
  hint?: string | null;
  actionLabel?: string;
  actionIcon?: DirectoryIconName;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  compact?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={[styles.empty, compact && styles.emptyCompact]}>
      <View style={[styles.emptyIcon, compact && styles.emptyIconCompact, { backgroundColor: theme.primarySurface }]}>
        <Ionicons name={icon} size={compact ? 22 : 30} color={theme.primary} />
      </View>
      <ThemedText style={[styles.emptyTitle, compact && styles.emptyTitleCompact]}>{title}</ThemedText>
      {hint ? (
        <ThemedText themeColor="textSecondary" type="small" style={styles.emptyHint}>
          {hint}
        </ThemedText>
      ) : null}
      {actionLabel && onAction ? (
        <DirectoryButton label={actionLabel} icon={actionIcon} onPress={onAction} style={styles.emptyAction} />
      ) : null}
      {secondaryLabel && onSecondary ? (
        <DirectoryButton
          label={secondaryLabel}
          variant="ghost"
          size="sm"
          onPress={onSecondary}
          style={styles.emptyAction}
        />
      ) : null}
    </View>
  );
}

/** Kept for existing callers: title + body empty state. */
export function DirectoryEmpty({ title, body }: { title: string; body: string }) {
  return <EmptyState title={title} hint={body} />;
}

/** Full error state with retry (themed StateView). */
export function ErrorView({
  title = "Something went wrong",
  message,
  onRetry,
  retryLabel = "Try again",
  icon = "cloud-offline-outline",
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  icon?: DirectoryIconName;
}) {
  return (
    <StateView
      icon={icon}
      tone="error"
      title={title}
      body={message}
      actionLabel={onRetry ? retryLabel : undefined}
      actionIcon={onRetry ? "refresh" : undefined}
      onAction={onRetry}
    />
  );
}

/** Pulsing card placeholders for list and detail loading. */
export function SkeletonCards({
  count = 3,
  label = "Loading businesses",
}: {
  count?: number;
  label?: string;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const pulse = usePulse();
  const bg = { backgroundColor: theme.backgroundElement };
  return (
    <Animated.View accessibilityRole="progressbar" accessibilityLabel={label} style={[styles.skeletonList, { opacity: pulse }]}>
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={[styles.card, styles.skeletonCard, { borderColor: theme.border, backgroundColor: theme.elevated }]}>
          <View style={[styles.skThumb, bg]} />
          <View style={styles.flexGapLarge}>
            <View style={[styles.skLine, bg, { width: "60%" }]} />
            <View style={[styles.skLine, bg, { width: "40%" }]} />
            <View style={[styles.skLine, bg, { width: index % 2 ? "70%" : "85%" }]} />
          </View>
        </View>
      ))}
    </Animated.View>
  );
}

/** Footer spinner for cursor pagination. */
export function ListFooterLoader({ visible }: { visible: boolean }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  if (!visible) return null;
  return <ActivityIndicator accessibilityLabel="Loading more" color={theme.primary} style={styles.footerLoader} />;
}

export const directoryStyles = StyleSheet.create({
  root: { flex: 1 },
  content: {
    paddingTop: Spacing.three,
    paddingHorizontal: DIRECTORY_GUTTER,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
    flexGrow: 1,
  },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  rowFields: { flexDirection: "row", gap: Spacing.two },
  rowField: { flex: 1 },
});

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  flex: { flex: 1 },
  flexGap: { flex: 1, gap: 2 },
  flexGapLarge: { flex: 1, gap: Spacing.two },
  pressed: { opacity: 0.7 },
  pressedCard: { opacity: 0.88, transform: [{ scale: 0.995 }] },
  disabled: { opacity: 0.5 },
  iconButton: { alignItems: "center", justifyContent: "center" },
  iconBadge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    paddingHorizontal: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBadgeText: { color: theme.textOnBrand, fontSize: 10, lineHeight: 12, fontWeight: "800" },
  header: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: DIRECTORY_GUTTER,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerText: { flex: 1 },
  headerTitle: { fontSize: 19, lineHeight: 25, fontWeight: "800" },
  headerAction: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  sectionTitleRow: { flexDirection: "row", alignItems: "flex-end", gap: Spacing.two, marginTop: Spacing.two },
  sectionTitle: { fontSize: 19, lineHeight: 25, fontWeight: "800" },
  card: { borderWidth: 1, borderRadius: BorderRadius.lg, padding: Spacing.three, gap: Spacing.three },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.two + 4 },
  cardHeaderIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  cardTitle: { fontSize: 17, lineHeight: 23, fontWeight: "800" },
  divider: { height: StyleSheet.hairlineWidth },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    flexShrink: 0,
    alignSelf: "flex-start",
  },
  badgeText: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "100%", flexShrink: 1 },
  metaText: { fontSize: 13, lineHeight: 18, fontWeight: "600", flexShrink: 1 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 14,
    minHeight: 38,
  },
  chipText: { fontSize: 14, lineHeight: 18, fontWeight: "600" },
  chipCount: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: "center", justifyContent: "center" },
  chipCountText: { fontSize: 11, lineHeight: 14, fontWeight: "800" },
  chipRow: { gap: Spacing.two, paddingHorizontal: DIRECTORY_GUTTER },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  button: {
    minHeight: 50,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    paddingHorizontal: Spacing.four,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
  },
  buttonSm: { minHeight: 40, paddingHorizontal: Spacing.three },
  buttonText: { fontSize: 16, lineHeight: 21, fontWeight: "700", flexShrink: 1 },
  buttonTextSm: { fontSize: 14, lineHeight: 18 },
  buttonRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  buttonRowItem: { flexGrow: 1, flexBasis: 140 },
  bottomBar: {
    paddingHorizontal: DIRECTORY_GUTTER,
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  field: { gap: 6 },
  labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Spacing.two },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  hint: { fontSize: 12, lineHeight: 17 },
  errorRow: { flexDirection: "row", alignItems: "flex-start", gap: 4 },
  input: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    minHeight: 48,
    fontSize: 16,
  },
  multiline: { minHeight: 120, textAlignVertical: "top" },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    minHeight: 46,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: Spacing.two },
  switchRow: { flexDirection: "row", alignItems: "center", gap: Spacing.three, minHeight: 44 },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 4,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.two,
    marginHorizontal: -Spacing.two,
    borderRadius: BorderRadius.md,
    minHeight: 52,
  },
  actionIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  stars: { flexDirection: "row", gap: 2 },
  starPicker: { flexDirection: "row", gap: Spacing.two },
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    padding: Spacing.three,
    gap: Spacing.two + 2,
    borderRadius: BorderRadius.md,
  },
  noticeAction: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: Spacing.one, alignSelf: "flex-start" },
  banner: { paddingHorizontal: DIRECTORY_GUTTER, paddingTop: Spacing.two },
  message: { fontSize: 13, lineHeight: 19 },
  empty: { alignItems: "center", paddingVertical: Spacing.six, paddingHorizontal: Spacing.four, gap: Spacing.two },
  emptyCompact: { paddingVertical: Spacing.four },
  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.one,
  },
  emptyIconCompact: { width: 48, height: 48, borderRadius: 24 },
  emptyTitle: { fontSize: 18, lineHeight: 24, fontWeight: "800", textAlign: "center" },
  emptyTitleCompact: { fontSize: 16, lineHeight: 22 },
  emptyHint: { textAlign: "center", maxWidth: 300 },
  emptyAction: { marginTop: Spacing.two, alignSelf: "center" },
  skeletonList: { gap: Spacing.three },
  skeletonCard: { flexDirection: "row", alignItems: "center" },
  skThumb: { width: 64, height: 64, borderRadius: BorderRadius.md },
  skLine: { height: 12, borderRadius: 6 },
  footerLoader: { marginVertical: Spacing.four },
});
