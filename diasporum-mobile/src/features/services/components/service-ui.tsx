/**
 * Service Marketplace UI kit — theme-aware primitives shared by every
 * services screen (light + dark via useTheme tokens): headers, cards, status
 * badges with friendly labels, chips, buttons, notices, list states and the
 * provider / request cards.
 *
 * Export names and existing props are stable (other screens import them);
 * new behaviour is opt-in through optional props.
 */
import React, { useEffect, useState, type ComponentProps } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ThemedText } from "@/components/themed-text";
import { ErrorState } from "@/shared/components/error-state";
import { usePulse } from "@/shared/components/screen-states";
import { Colors } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { ApiClient } from "@/core/api/api-client";
import { createServiceMarketplaceApi } from "../services/service-marketplace-api";
import type {
  ServiceProvider,
  ServiceRequest,
} from "../types/service-marketplace-types";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import {
  formatBudget,
  formatKm,
  formatServiceDate,
  statusLabel,
  statusToneKey,
  timeAgo,
  type StatusToneKey,
} from "../utils/service-format";

export {
  formatBudget,
  formatDuration,
  formatMoney,
  formatServiceDate,
  formatServiceDateTime,
  statusLabel,
  statusToneKey,
  timeAgo,
} from "../utils/service-format";

export type ServiceIconName = ComponentProps<typeof Ionicons>["name"];
type Theme = (typeof Colors)["light"] | (typeof Colors)["dark"];

/** Side gutter used by every services screen. */
export const SERVICE_GUTTER = Spacing.three;

// ------------------------------------------------------------------ colours

/**
 * Filled brand colour that keeps white text readable in both schemes
 * (light: primary, dark: primaryDark — the light `primary` is too pale
 * for white text on the dark palette).
 */
export function useBrandFill(): string {
  const theme = useTheme();
  const scheme = useColorScheme();
  return scheme === "dark" ? theme.primaryDark : theme.primary;
}

/** Foreground + surface pair for a semantic tone. */
export function toneColors(
  tone: StatusToneKey,
  theme: Theme,
): { fg: string; bg: string } {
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

/**
 * Text colour for a status. Pass the active theme for scheme-aware colours;
 * without it the light palette is used (backwards compatible).
 */
export function statusTone(status: string, theme: Theme = Colors.light): string {
  return toneColors(statusToneKey(status), theme).fg;
}

/** Theme-aware {fg, bg} for a status badge. */
export function useStatusColors(status: string) {
  const theme = useTheme();
  return toneColors(statusToneKey(status), theme);
}

export function formatDistance(meters: number | null): string | null {
  if (meters == null) return null;
  if (meters < 1000) return `${Math.round(meters)} m away`;
  return `${(meters / 1000).toFixed(1)} km away`;
}

export function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

// ------------------------------------------------------------------ header

/** Round icon button used in headers and cards. */
export function IconButton({
  icon,
  label,
  onPress,
  color,
  background,
  size = 40,
}: {
  icon: ServiceIconName;
  label: string;
  onPress: () => void;
  color?: string;
  background?: string;
  size?: number;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [
        styles.iconButton,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: background ?? theme.backgroundElement,
        },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={Math.round(size * 0.52)} color={color ?? theme.text} />
    </Pressable>
  );
}

export function ScreenHeader({
  title,
  back = false,
  menu = false,
  subtitle,
  right,
  onBack,
}: {
  title: string;
  back?: boolean;
  menu?: boolean;
  /** Optional muted line under the title. */
  subtitle?: string;
  /** Optional trailing element (rendered before the menu button). */
  right?: React.ReactNode;
  /** Overrides the default back behaviour. */
  onBack?: () => void;
}) {
  const theme = useTheme();
  const router = useRouter();
  // The Services drawer is feature-level (services/_layout); this button
  // just opens it.
  const { openRight } = useNavigationDrawers();
  return (
    <View style={[styles.header, { borderBottomColor: theme.border }]}>
      {back ? (
        <IconButton
          icon="chevron-back"
          label="Go back"
          onPress={
            onBack ??
            (() =>
              router.canGoBack()
                ? router.back()
                : router.replace("/(app)/services" as never))
          }
        />
      ) : null}
      <View style={styles.headerText}>
        <ThemedText
          style={styles.headerTitle}
          numberOfLines={1}
          accessibilityRole="header"
        >
          {title}
        </ThemedText>
        {subtitle ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      {right}
      {menu ? (
        <IconButton
          icon="menu-outline"
          label="Open services menu"
          onPress={openRight}
        />
      ) : null}
    </View>
  );
}

export function SectionLabel({
  label,
  actionLabel,
  onAction,
}: {
  label: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.sectionLabelRow}>
      <ThemedText
        type="smallBold"
        themeColor="textSecondary"
        style={styles.sectionLabel}
        accessibilityRole="header"
      >
        {label}
      </ThemedText>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          onPress={onAction}
          hitSlop={8}
        >
          <ThemedText type="smallBold" style={{ color: theme.primary }}>
            {actionLabel}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Larger in-content heading ("Reviews", "Quotes" …) with optional action. */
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          onPress={onAction}
          hitSlop={8}
        >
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
  tone?: StatusToneKey | "muted";
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const surface =
    tone === "muted"
      ? { backgroundColor: theme.backgroundElement, borderColor: theme.backgroundElement }
      : tone
        ? (() => {
            const colors = toneColors(tone, theme);
            return { backgroundColor: colors.bg, borderColor: colors.bg };
          })()
        : { backgroundColor: theme.background, borderColor: theme.border };
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={({ pressed }) => [styles.sectionCard, surface, pressed && styles.pressedCard, style]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.sectionCard, surface, style]}>{children}</View>;
}

export function StatusBadge({
  status,
  label,
  icon,
}: {
  status: string;
  label?: string;
  icon?: ServiceIconName;
}) {
  const { fg, bg } = useStatusColors(status);
  const text = label ?? statusLabel(status);
  return (
    <View
      style={[styles.badge, { backgroundColor: bg }]}
      accessibilityLabel={`Status ${text}`}
    >
      {icon ? <Ionicons name={icon} size={12} color={fg} /> : null}
      <ThemedText style={[styles.badgeText, { color: fg }]} numberOfLines={1}>
        {text}
      </ThemedText>
    </View>
  );
}

/** Small icon + text meta item ("2.4 km away", "Posted 3 d ago"). */
export function MetaItem({
  icon,
  label,
  color,
}: {
  icon: ServiceIconName;
  label: string;
  color?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.metaItem}>
      <Ionicons name={icon} size={14} color={color ?? theme.textSecondary} />
      <ThemedText
        style={[styles.metaText, { color: color ?? theme.textSecondary }]}
        numberOfLines={1}
      >
        {label}
      </ThemedText>
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  disabled,
  icon,
  accessibilityLabel,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  icon?: ServiceIconName;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const fill = useBrandFill();
  const fg = selected ? BrandColors.white : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? fill : theme.backgroundElement,
          borderColor: selected ? fill : theme.border,
          opacity: disabled ? 0.45 : 1,
        },
        pressed && styles.pressed,
      ]}
    >
      {icon ? <Ionicons name={icon} size={15} color={fg} /> : null}
      <ThemedText style={[styles.chipText, { color: fg }]} numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** Horizontally scrolling chip row with screen gutters. */
export function ChipRow({ children }: { children: React.ReactNode }) {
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

export function Avatar({
  name,
  business,
  size = 44,
}: {
  name: string;
  business?: boolean;
  size?: number;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: theme.primarySurface,
        },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      {business ? (
        <Ionicons name="briefcase-outline" size={size * 0.45} color={theme.primary} />
      ) : (
        <ThemedText
          style={{
            color: theme.primary,
            fontSize: size * 0.36,
            lineHeight: size * 0.46,
            fontWeight: "800",
          }}
        >
          {initials(name) || "?"}
        </ThemedText>
      )}
    </View>
  );
}

// ------------------------------------------------------------------ buttons

export type ServiceButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "danger";

/** Theme-aware button with loading + disabled states (prevents double taps). */
export function ServiceButton({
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
  variant?: ServiceButtonVariant;
  icon?: ServiceIconName;
  loading?: boolean;
  disabled?: boolean;
  size?: "md" | "sm";
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  const theme = useTheme();
  const fill = useBrandFill();
  const palette: Record<ServiceButtonVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: fill, fg: BrandColors.white, border: fill },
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
        <ActivityIndicator size="small" color={c.fg} accessibilityLabel={`${label} — loading`} />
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

/** Two buttons side by side that wrap on very narrow screens. */
export function ButtonRow({ children }: { children: React.ReactNode }) {
  return <View style={styles.buttonRow}>{children}</View>;
}

/** Sticky bottom bar for a screen's primary action (adds the bottom inset). */
export function BottomActionBar({ children }: { children: React.ReactNode }) {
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

export interface SelectOption {
  id: string;
  label: string;
  description?: string | null;
}

export function SelectField({
  label,
  placeholder = "Select…",
  value,
  options,
  onSelect,
  disabled,
  required,
  emptyText = "No options available",
  error,
  hint,
}: {
  label: string;
  placeholder?: string;
  value: SelectOption | null;
  options: SelectOption[];
  onSelect: (option: SelectOption) => void;
  disabled?: boolean;
  required?: boolean;
  emptyText?: string;
  error?: string | null;
  hint?: string;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.selectWrap}>
      <ThemedText style={styles.selectLabel}>
        {label}
        {required ? <ThemedText style={{ color: theme.error }}> *</ThemedText> : null}
      </ThemedText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={value ? `Selected: ${value.label}` : placeholder}
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[
          styles.selectField,
          {
            backgroundColor: theme.backgroundElement,
            borderColor: error ? theme.error : theme.border,
            opacity: disabled ? 0.55 : 1,
          },
        ]}
      >
        <ThemedText
          style={[styles.flex, value ? null : { color: theme.textSecondary }]}
          numberOfLines={1}
        >
          {value ? value.label : placeholder}
        </ThemedText>
        <Ionicons
          name={disabled ? "lock-closed-outline" : "chevron-down"}
          size={18}
          color={theme.textSecondary}
        />
      </Pressable>
      {error ? (
        <ThemedText style={[styles.fieldHint, { color: theme.error }]} accessibilityRole="alert">
          {error}
        </ThemedText>
      ) : hint ? (
        <ThemedText style={styles.fieldHint} themeColor="textSecondary">
          {hint}
        </ThemedText>
      ) : null}
      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.sheetRoot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Close ${label}`}
            style={styles.modalBackdrop}
            onPress={() => setOpen(false)}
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
            <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
            <ThemedText style={styles.sheetTitle} accessibilityRole="header">
              {label}
            </ThemedText>
            <ScrollView style={styles.modalList} bounces={false}>
              {options.length === 0 ? (
                <ThemedText type="small" themeColor="textSecondary" style={styles.modalEmpty}>
                  {emptyText}
                </ThemedText>
              ) : (
                options.map((option) => {
                  const selected = option.id === value?.id;
                  return (
                    <Pressable
                      key={option.id}
                      accessibilityRole="button"
                      accessibilityLabel={option.label}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        onSelect(option);
                        setOpen(false);
                      }}
                      style={({ pressed }) => [
                        styles.modalOption,
                        {
                          backgroundColor: selected
                            ? theme.primarySurface
                            : pressed
                              ? theme.backgroundElement
                              : "transparent",
                        },
                      ]}
                    >
                      <View style={styles.flexGap}>
                        <ThemedText
                          type="smallBold"
                          style={selected ? { color: theme.primary } : null}
                        >
                          {option.label}
                        </ThemedText>
                        {option.description ? (
                          <ThemedText type="small" themeColor="textSecondary">
                            {option.description}
                          </ThemedText>
                        ) : null}
                      </View>
                      {selected ? (
                        <Ionicons name="checkmark-circle" size={20} color={theme.primary} />
                      ) : null}
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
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
  const theme = useTheme();
  return (
    <View
      style={[
        styles.searchBar,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}
    >
      <Ionicons name="search" size={18} color={theme.textSecondary} />
      <TextInput
        accessibilityLabel={accessibilityLabel ?? placeholder}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={theme.textSecondary}
        style={[styles.searchInput, { color: theme.text }]}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={() => onChange("")}
          hitSlop={8}
        >
          <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------------ rows

export function InfoRow({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.infoRow} accessible accessibilityLabel={`${label}: ${value}`}>
      <View style={[styles.infoIcon, { backgroundColor: theme.primarySurface }]}>
        <Ionicons name={icon} size={15} color={theme.primary} />
      </View>
      <ThemedText type="small" themeColor="textSecondary" style={styles.infoLabel}>
        {label}
      </ThemedText>
      <ThemedText type="smallBold" style={styles.infoValue} numberOfLines={3}>
        {value}
      </ThemedText>
    </View>
  );
}

export function ActionRow({
  icon,
  label,
  detail,
  danger,
  onPress,
  disabled,
  loading,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  detail?: string;
  danger?: boolean;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  const theme = useTheme();
  const color = danger ? theme.error : theme.text;
  const iconColor = danger ? theme.error : theme.primary;
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={detail}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionRow,
        pressed ? { backgroundColor: theme.backgroundElement } : null,
        isDisabled ? styles.disabled : null,
      ]}
    >
      <View
        style={[
          styles.actionIcon,
          { backgroundColor: danger ? theme.errorSurface : theme.primarySurface },
        ]}
      >
        <Ionicons name={icon} size={18} color={iconColor} />
      </View>
      <View style={styles.actionBody}>
        <ThemedText type="smallBold" style={{ color }}>
          {label}
        </ThemedText>
        {detail ? (
          <ThemedText type="small" themeColor="textSecondary">
            {detail}
          </ThemedText>
        ) : null}
      </View>
      {loading ? (
        <ActivityIndicator size="small" color={theme.textSecondary} />
      ) : (
        <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
      )}
    </Pressable>
  );
}

export function RatingStars({
  rating,
  size = 14,
}: {
  rating: number;
  size?: number;
}) {
  const theme = useTheme();
  return (
    <View style={styles.stars} accessible accessibilityLabel={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Ionicons
          key={star}
          name={star <= Math.round(rating) ? "star" : "star-outline"}
          size={size}
          color={theme.warning}
        />
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ notices

/** Tinted callout with icon, title, body and an optional inline action. */
export function Notice({
  tone = "neutral",
  icon,
  title,
  body,
  actionLabel,
  onAction,
  children,
}: {
  tone?: StatusToneKey;
  icon?: ServiceIconName;
  title?: string;
  body?: string | null;
  actionLabel?: string;
  onAction?: () => void;
  children?: React.ReactNode;
}) {
  const theme = useTheme();
  const colors =
    tone === "neutral"
      ? { fg: theme.textSecondary, bg: theme.backgroundElement }
      : toneColors(tone, theme);
  const defaultIcon: ServiceIconName =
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
    </View>
  );
}

/** Inline error/feedback banner; renders nothing without a message. */
export function InlineAlert({
  message,
  tone = "error",
}: {
  message: string | null | undefined;
  tone?: StatusToneKey;
}) {
  if (!message) return null;
  return <Notice tone={tone} body={message} />;
}

export function LeadMarketplaceNotice({ compact = false }: { compact?: boolean }) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(!compact);
  return (
    <View style={[styles.notice, { backgroundColor: theme.backgroundElement }]}>
      <Ionicons name="shield-checkmark-outline" size={20} color={theme.primary} />
      <View style={styles.flexGap}>
        <ThemedText type="smallBold">Discovery and contact only</ThemedText>
        {expanded ? (
          <ThemedText type="small" themeColor="textSecondary">
            DIASPORUM does not book work, hold payments, or guarantee providers.
            Agree on scope, price, safety, and payment directly. Lead access
            charges unlock contact capabilities, not completed work.
          </ThemedText>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Learn how services work"
            onPress={() => setExpanded(true)}
            hitSlop={8}
          >
            <ThemedText type="small" style={{ color: theme.primary }}>
              Learn more
            </ThemedText>
          </Pressable>
        )}
      </View>
    </View>
  );
}

/**
 * Horizontal progress tracker (onboarding, engagement). `current` is the
 * index of the active step; `failed` marks the current step as blocked.
 */
export function StepTracker({
  steps,
  current,
  failed = false,
}: {
  steps: string[];
  current: number;
  failed?: boolean;
}) {
  const theme = useTheme();
  const fill = useBrandFill();
  return (
    <View
      style={styles.tracker}
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${current + 1} of ${steps.length}: ${steps[current] ?? ""}`}
    >
      {steps.map((step, index) => {
        const done = index < current;
        const active = index === current;
        const dot = failed && active ? theme.error : done || active ? fill : theme.backgroundSelected;
        return (
          <View key={step} style={styles.trackerStep}>
            <View style={styles.trackerLineRow}>
              <View
                style={[
                  styles.trackerLine,
                  { backgroundColor: index === 0 ? "transparent" : done || active ? fill : theme.border },
                ]}
              />
              <View style={[styles.trackerDot, { backgroundColor: dot }]}>
                {done ? (
                  <Ionicons name="checkmark" size={12} color={BrandColors.white} />
                ) : failed && active ? (
                  <Ionicons name="close" size={12} color={BrandColors.white} />
                ) : (
                  <ThemedText style={styles.trackerNumber}>{index + 1}</ThemedText>
                )}
              </View>
              <View
                style={[
                  styles.trackerLine,
                  {
                    backgroundColor:
                      index === steps.length - 1 ? "transparent" : done ? fill : theme.border,
                  },
                ]}
              />
            </View>
            <ThemedText
              style={[
                styles.trackerLabel,
                { color: active ? theme.text : theme.textSecondary },
                active && styles.trackerLabelActive,
              ]}
              numberOfLines={2}
            >
              {step}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

// ------------------------------------------------------------------ cards

export function ProviderCard({
  provider,
  onPress,
}: {
  provider: ServiceProvider;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const router = useRouter();
  const distance = formatDistance(provider.distanceMeters);
  const radius = formatKm(provider.radiusKm);
  const shown = provider.categories.slice(0, 3);
  const more = provider.categories.length - shown.length;
  const showStatus = provider.canManage || provider.status !== "ACTIVE";
  const badgeStatus =
    provider.canManage && provider.onboardingStatus !== "APPROVED"
      ? provider.onboardingStatus
      : provider.status;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${provider.displayName}`}
      onPress={
        onPress ??
        (() => router.push(`/(app)/services/providers/${provider.id}` as never))
      }
      style={({ pressed }) => [
        styles.card,
        { borderColor: theme.border, backgroundColor: theme.background },
        pressed && styles.pressedCard,
      ]}
    >
      <View style={styles.cardHeader}>
        <Avatar name={provider.displayName} business={provider.businessAccountId != null} />
        <View style={styles.cardHeaderText}>
          <ThemedText style={styles.cardTitle} numberOfLines={1}>
            {provider.displayName}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {provider.businessAccountId ? "Business provider" : "Independent provider"}
          </ThemedText>
        </View>
        {showStatus ? <StatusBadge status={badgeStatus} /> : null}
      </View>
      {provider.description ? (
        <ThemedText type="small" numberOfLines={2} style={styles.cardBody}>
          {provider.description}
        </ThemedText>
      ) : null}
      {shown.length ? (
        <View style={styles.tagRow}>
          {shown.map((category) => (
            <View
              key={category.id}
              style={[styles.tag, { backgroundColor: theme.primarySurface }]}
            >
              <ThemedText style={[styles.tagText, { color: theme.primary }]} numberOfLines={1}>
                {category.displayName}
              </ThemedText>
            </View>
          ))}
          {more > 0 ? (
            <View style={[styles.tag, { backgroundColor: theme.backgroundElement }]}>
              <ThemedText style={[styles.tagText, { color: theme.textSecondary }]}>
                +{more} more
              </ThemedText>
            </View>
          ) : null}
        </View>
      ) : null}
      {distance || radius ? (
        <View style={styles.metaRow}>
          {distance ? <MetaItem icon="location-outline" label={distance} color={theme.primary} /> : null}
          {radius ? <MetaItem icon="radio-outline" label={`Covers ${radius}`} /> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

export function RequestCard({
  request,
  providerId,
}: {
  request: ServiceRequest;
  providerId?: string;
}) {
  const theme = useTheme();
  const router = useRouter();
  const budget = formatBudget(request.budgetMin, request.budgetMax, request.currencyCode);
  const distance = formatDistance(request.distanceMeters);
  const posted = request.publishedAt ?? request.createdAt;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${request.title}`}
      onPress={() =>
        router.push(
          `/(app)/services/requests/${request.id}${providerId ? `?providerId=${providerId}` : ""}` as never,
        )
      }
      style={({ pressed }) => [
        styles.card,
        { borderColor: theme.border, backgroundColor: theme.background },
        pressed && styles.pressedCard,
      ]}
    >
      <View style={styles.cardTop}>
        <View style={[styles.tag, styles.shrink, { backgroundColor: theme.primarySurface }]}>
          <Ionicons name="construct-outline" size={12} color={theme.primary} />
          <ThemedText style={[styles.tagText, { color: theme.primary }]} numberOfLines={1}>
            {request.categoryDisplayName}
          </ThemedText>
        </View>
        <StatusBadge status={request.status} />
      </View>
      <ThemedText style={styles.cardTitle} numberOfLines={2}>
        {request.title}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
        {request.description}
      </ThemedText>
      <View style={[styles.cardDivider, { backgroundColor: theme.border }]} />
      <View style={styles.metaRow}>
        <MetaItem
          icon="wallet-outline"
          label={budget ?? "Budget open"}
          color={budget ? theme.text : undefined}
        />
        <MetaItem
          icon="calendar-outline"
          label={request.preferredDate ? formatServiceDate(request.preferredDate) : "Flexible date"}
        />
        {distance ? <MetaItem icon="location-outline" label={distance} /> : null}
        {request.mediaIds.length ? (
          <MetaItem icon="images-outline" label={`${request.mediaIds.length}`} />
        ) : null}
      </View>
      {posted ? (
        <ThemedText style={styles.cardFoot} themeColor="textMuted">
          {request.status === "DRAFT" ? "Created" : "Posted"} {timeAgo(posted)}
        </ThemedText>
      ) : null}
    </Pressable>
  );
}

// ------------------------------------------------------------------ states

/** Pulsing card placeholders for list loading. */
export function SkeletonCards({
  count = 3,
  label = "Loading services",
}: {
  count?: number;
  label?: string;
}) {
  const theme = useTheme();
  const pulse = usePulse();
  const bg = { backgroundColor: theme.backgroundElement };
  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={[styles.skeletonList, { opacity: pulse }]}
    >
      {Array.from({ length: count }, (_, index) => (
        <View
          key={index}
          style={[styles.card, { borderColor: theme.border, backgroundColor: theme.background }]}
        >
          <View style={styles.cardHeader}>
            <View style={[styles.skCircle, bg]} />
            <View style={styles.cardHeaderText}>
              <View style={[styles.skLine, bg, { width: "55%" }]} />
              <View style={[styles.skLine, bg, { width: "35%" }]} />
            </View>
          </View>
          <View style={[styles.skLine, bg, { width: "92%" }]} />
          <View style={[styles.skLine, bg, { width: index % 2 ? "60%" : "75%" }]} />
        </View>
      ))}
    </Animated.View>
  );
}

/** Centred empty state with optional primary / secondary actions. */
export function EmptyState({
  icon = "albums-outline",
  title,
  hint,
  actionLabel,
  actionIcon,
  onAction,
  secondaryLabel,
  onSecondary,
}: {
  icon?: ServiceIconName;
  title: string;
  hint?: string | null;
  actionLabel?: string;
  actionIcon?: ServiceIconName;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: theme.primarySurface }]}>
        <Ionicons name={icon} size={30} color={theme.primary} />
      </View>
      <ThemedText style={styles.emptyTitle}>{title}</ThemedText>
      {hint ? (
        <ThemedText themeColor="textSecondary" type="small" style={styles.emptyHint}>
          {hint}
        </ThemedText>
      ) : null}
      {actionLabel && onAction ? (
        <ServiceButton
          label={actionLabel}
          icon={actionIcon}
          onPress={onAction}
          style={styles.emptyAction}
        />
      ) : null}
      {secondaryLabel && onSecondary ? (
        <ServiceButton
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

export function CollectionState({
  loading,
  error,
  empty,
  onRetry,
  emptyText = "Nothing here yet",
  emptyIcon = "albums-outline",
  emptyHint = "Try another filter or check back later.",
  actionLabel,
  actionIcon,
  onAction,
  secondaryLabel,
  onSecondary,
}: {
  loading: boolean;
  error: string | null;
  empty: boolean;
  onRetry: () => void;
  emptyText?: string;
  emptyIcon?: keyof typeof Ionicons.glyphMap;
  /** Guidance under the empty title. */
  emptyHint?: string | null;
  /** Optional call to action on the empty state. */
  actionLabel?: string;
  actionIcon?: ServiceIconName;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  if (loading) return <SkeletonCards />;
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (empty) {
    return (
      <EmptyState
        icon={emptyIcon}
        title={emptyText}
        hint={emptyHint}
        actionLabel={actionLabel}
        actionIcon={actionIcon}
        onAction={onAction}
        secondaryLabel={secondaryLabel}
        onSecondary={onSecondary}
      />
    );
  }
  return null;
}

/** Footer spinner for cursor pagination. */
export function ListFooterLoader({ visible }: { visible: boolean }) {
  const theme = useTheme();
  if (!visible) return null;
  return (
    <ActivityIndicator
      accessibilityLabel="Loading more"
      color={theme.primary}
      style={styles.footerLoader}
    />
  );
}

// ------------------------------------------------------------------ media

export function ServiceRequestImage({
  client,
  requestId,
  mediaId,
  style,
}: {
  client: ApiClient;
  requestId: string;
  mediaId: string;
  style?: StyleProp<ImageStyle>;
}) {
  const theme = useTheme();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    createServiceMarketplaceApi(client)
      .mediaDownloadUrl(requestId, mediaId)
      .then((result) => {
        if (active) setUri(result.downloadUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [client, mediaId, requestId]);
  if (failed) {
    return (
      <View
        style={[styles.image, styles.imagePlaceholder, { backgroundColor: theme.backgroundElement }, style as StyleProp<ViewStyle>]}
        accessibilityLabel="Image unavailable"
      >
        <Ionicons name="image-outline" size={24} color={theme.textMuted} />
      </View>
    );
  }
  if (!uri)
    return (
      <View
        style={[styles.image, styles.imagePlaceholder, { backgroundColor: theme.backgroundElement }, style as StyleProp<ViewStyle>]}
      >
        <ActivityIndicator accessibilityLabel="Loading request image" color={theme.textSecondary} />
      </View>
    );
  return (
    <Image
      source={{ uri }}
      style={[styles.image, style]}
      accessibilityLabel="Service request image"
    />
  );
}

export const serviceStyles = StyleSheet.create({
  root: { flex: 1 },
  keyboard: { flex: 1 },
  content: {
    paddingTop: Spacing.three,
    paddingHorizontal: SERVICE_GUTTER,
    gap: Spacing.three,
    flexGrow: 1,
    paddingBottom: Spacing.six,
  },
  input: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
    minHeight: 48,
    fontSize: 15,
  },
  multiline: { minHeight: 110, textAlignVertical: "top" },
  actions: { gap: Spacing.three },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  /** Full-bleed horizontal list inside padded content. */
  bleed: { marginHorizontal: -SERVICE_GUTTER },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexGap: { flex: 1, gap: 2 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
  pressedCard: { opacity: 0.88, transform: [{ scale: 0.995 }] },
  disabled: { opacity: 0.5 },
  iconButton: { alignItems: "center", justifyContent: "center" },
  header: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: SERVICE_GUTTER,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerText: { flex: 1, gap: 0 },
  headerTitle: { fontSize: 19, lineHeight: 25, fontWeight: "800" },
  sectionLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: Spacing.one,
  },
  sectionLabel: {
    fontSize: 12,
    lineHeight: 16,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  sectionTitle: { fontSize: 19, lineHeight: 25, fontWeight: "800" },
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    padding: Spacing.three,
    gap: Spacing.two + 2,
    borderRadius: BorderRadius.md,
  },
  noticeAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: Spacing.one,
    alignSelf: "flex-start",
  },
  card: {
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 4,
  },
  cardHeaderText: { flex: 1, gap: 2 },
  cardTitle: { fontSize: 17, lineHeight: 23, fontWeight: "700" },
  cardBody: { lineHeight: 20 },
  cardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: Spacing.two,
  },
  cardDivider: { height: StyleSheet.hairlineWidth, marginVertical: 2 },
  cardFoot: { fontSize: 12, lineHeight: 16 },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: Spacing.three,
    rowGap: Spacing.one,
  },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "100%" },
  metaText: { fontSize: 13, lineHeight: 18, fontWeight: "600", flexShrink: 1 },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    maxWidth: "100%",
  },
  tagText: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
  sectionCard: {
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    flexShrink: 0,
  },
  badgeText: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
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
  chipRow: { gap: Spacing.two, paddingHorizontal: SERVICE_GUTTER },
  avatar: { alignItems: "center", justifyContent: "center" },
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
  bottomBar: {
    paddingHorizontal: SERVICE_GUTTER,
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  selectWrap: { gap: Spacing.one },
  selectLabel: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  selectField: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    minHeight: 48,
  },
  fieldHint: { fontSize: 12, lineHeight: 16 },
  sheetRoot: { flex: 1, justifyContent: "flex-end" },
  modalBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SERVICE_GUTTER,
    maxHeight: "75%",
    gap: Spacing.two,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginTop: Spacing.two,
  },
  sheetTitle: { fontSize: 18, lineHeight: 24, fontWeight: "800", paddingVertical: Spacing.one },
  modalList: { flexGrow: 0 },
  modalEmpty: { padding: Spacing.three },
  modalOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderRadius: BorderRadius.md,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    minHeight: 48,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: Spacing.two },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 2,
  },
  infoIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  infoLabel: { width: 92 },
  infoValue: { flex: 1, textAlign: "right" },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 4,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.two,
    borderRadius: BorderRadius.md,
    minHeight: 52,
  },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  actionBody: { flex: 1, gap: 1 },
  stars: { flexDirection: "row", gap: 2 },
  tracker: { flexDirection: "row" },
  trackerStep: { flex: 1, alignItems: "center", gap: 6 },
  trackerLineRow: { flexDirection: "row", alignItems: "center", alignSelf: "stretch" },
  trackerLine: { flex: 1, height: 2 },
  trackerDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  trackerNumber: { color: BrandColors.white, fontSize: 11, lineHeight: 14, fontWeight: "800" },
  trackerLabel: { fontSize: 11, lineHeight: 14, textAlign: "center", paddingHorizontal: 2 },
  trackerLabelActive: { fontWeight: "800" },
  skeletonList: { gap: Spacing.three },
  skCircle: { width: 44, height: 44, borderRadius: 22 },
  skLine: { height: 12, borderRadius: 6 },
  empty: {
    alignItems: "center",
    paddingVertical: Spacing.six,
    paddingHorizontal: Spacing.four,
    gap: Spacing.two,
  },
  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.one,
  },
  emptyTitle: { fontSize: 18, lineHeight: 24, fontWeight: "800", textAlign: "center" },
  emptyHint: { textAlign: "center", maxWidth: 300 },
  emptyAction: { marginTop: Spacing.two, alignSelf: "center" },
  footerLoader: { marginVertical: Spacing.four },
  image: { width: "100%", height: 220, borderRadius: BorderRadius.md },
  imagePlaceholder: { alignItems: "center", justifyContent: "center" },
});
