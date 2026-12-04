/**
 * Small building blocks shared by the advertiser screens: screen shell,
 * section card, status pill, option chips, date field, stat tile and empty
 * state.
 */

import React, { useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { NavDrawerButton } from "@/core/navigation/nav-drawer-button";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { StatusTone } from "../utils/campaign-status";
import { parseDateInput, parseTimeInput, toDateInput, toTimeInput } from "../utils/campaign-form";
import { StaticColors } from '@/constants/theme';

export type IconName = React.ComponentProps<typeof Ionicons>["name"];

// ── Shell ───────────────────────────────────────────────────────────────────

export function AdsShell({
  title,
  subtitle,
  children,
  backFallback = "/(app)/ads",
  scroll = true,
  flat = false,
  hideDrawer = true,
  right,
}: {
  title: string;
  /** Small caption under the title. */
  subtitle?: string;
  children: React.ReactNode;
  backFallback?: string;
  scroll?: boolean;
  /** Edge-to-edge timeline layout: plain canvas, no card gutter or gaps. */
  flat?: boolean;
  /** Hide the nav-drawer button (hamburger) in the header. */
  hideDrawer?: boolean;
  /** Optional trailing header action(s). */
  right?: React.ReactNode;
}) {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(backFallback as never);
  };
  return (
    <View
      style={[styles.root, { backgroundColor: flat ? theme.background : theme.backgroundElement }]}
    >
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top,
            backgroundColor: theme.background,
            borderBottomColor: theme.divider,
          },
        ]}
      >
        <Pressable
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={10}
          style={({ pressed }) => [styles.backButton, pressed && { backgroundColor: theme.pressed }]}
        >
          <Ionicons name="arrow-back" size={22} color={theme.text} />
        </Pressable>
        {!hideDrawer ? <NavDrawerButton /> : null}
        <View style={styles.titleBlock}>
          <ThemedText
            style={TextStyles.headline}
            numberOfLines={1}
            accessibilityRole="header"
            maxFontSizeMultiplier={1.4}
          >
            {title}
          </ThemedText>
          {subtitle ? (
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
              {subtitle}
            </ThemedText>
          ) : null}
        </View>
        {right}
      </View>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[
            flat ? styles.flatContent : styles.content,
            { paddingBottom: insets.bottom + Spacing.five },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.fill, { paddingBottom: insets.bottom }]}>{children}</View>
      )}
    </View>
  );
}

// ── Flat (timeline-style) primitives ────────────────────────────────────────

/** Edge-to-edge section separated by a hairline, for `flat` shells. */
export function ListSection({
  title,
  subtitle,
  right,
  children,
}: {
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.listSection, { backgroundColor: theme.backgroundElement }]}>
      {title ? (
        <View style={styles.listSectionHead}>
          <View style={styles.sectionHeadText}>
            <ThemedText style={TextStyles.headline} accessibilityRole="header">
              {title}
            </ThemedText>
            {subtitle ? (
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                {subtitle}
              </ThemedText>
            ) : null}
          </View>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

function useToneColors(): Record<StatusTone, { bg: string; fg: string }> {
  const theme = useTheme();
  return {
    neutral: { bg: theme.backgroundSelected, fg: theme.textSecondary },
    info: { bg: theme.primarySurface, fg: theme.primary },
    success: { bg: theme.successSurface, fg: theme.success },
    warning: { bg: theme.warningSurface, fg: theme.warning },
    danger: { bg: theme.errorSurface, fg: theme.error },
  };
}

/** Status as a coloured dot and label — no tinted pill. */
export function StatusText({ label, tone }: { label: string; tone: StatusTone }) {
  const fg = useToneColors()[tone].fg;
  return (
    <View style={styles.statusText}>
      <View style={[styles.pillDot, { backgroundColor: fg }]} />
      <ThemedText style={[TextStyles.buttonSmall, { color: fg }]} numberOfLines={1}>
        {label}
      </ThemedText>
    </View>
  );
}

export function PillButton({
  label,
  onPress,
  variant = "solid",
  icon,
  loading,
  disabled,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: "solid" | "outline" | "danger";
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const theme = useTheme();
  const solid = variant === "solid";
  const fg = solid ? theme.onPrimary : variant === "danger" ? theme.error : theme.text;
  const off = !!(disabled || loading);
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: !!loading }}
      style={({ pressed }) => [
        styles.pillButton,
        solid
          ? {
              backgroundColor: pressed ? theme.primaryPressed : theme.primary,
              borderColor: "transparent",
            }
          : { borderColor: theme.border, backgroundColor: pressed ? theme.pressed : "transparent" },
        off && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={16} color={fg} /> : null}
          <ThemedText style={[TextStyles.button, { color: fg }]} numberOfLines={1}>
            {label}
          </ThemedText>
        </>
      )}
    </Pressable>
  );
}

/** Equal-width tabs with an underline on the selected one. */
export function UnderlineTabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.tabs, { borderBottomColor: theme.divider }]} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            style={({ pressed }) => [styles.tab, pressed && { backgroundColor: theme.pressed }]}
          >
            <ThemedText
              style={[
                TextStyles.name,
                { color: on ? theme.text : theme.textSecondary },
                on && styles.tabActive,
              ]}
              numberOfLines={1}
            >
              {o.label}
            </ThemedText>
            <View
              style={[styles.tabIndicator, { backgroundColor: on ? theme.primary : "transparent" }]}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

/** Big number over a small label, without a tile. */
export function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <ThemedText
        style={[TextStyles.title, styles.tabular]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </ThemedText>
      <ThemedText style={TextStyles.caption} themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

// ── Section ─────────────────────────────────────────────────────────────────

export function Section({
  title,
  subtitle,
  icon,
  right,
  children,
  error,
}: {
  title: string;
  subtitle?: string;
  /** Optional icon badge before the title. */
  icon?: IconName;
  /** Optional element at the end of the title row. */
  right?: React.ReactNode;
  children: React.ReactNode;
  error?: string | null;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.section,
        { backgroundColor: theme.background, borderColor: error ? theme.error : theme.border },
      ]}
    >
      <View style={styles.sectionHead}>
        {icon ? (
          <View style={[styles.sectionIcon, { backgroundColor: theme.primarySurface }]}>
            <Ionicons name={icon} size={16} color={theme.primary} />
          </View>
        ) : null}
        <View style={styles.sectionHeadText}>
          <ThemedText style={styles.sectionTitle}>{title}</ThemedText>
          {subtitle ? (
            <ThemedText style={styles.sectionSubtitle} themeColor="textSecondary">
              {subtitle}
            </ThemedText>
          ) : null}
        </View>
        {right}
      </View>
      {children}
      {error ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle" size={14} color={theme.error} />
          <ThemedText style={[styles.error, { color: theme.error }]} accessibilityRole="alert">
            {error}
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

// ── Status pill ─────────────────────────────────────────────────────────────

export function StatusPill({ label, tone }: { label: string; tone: StatusTone }) {
  const c = useToneColors()[tone];
  return (
    <View style={[styles.pill, { backgroundColor: c.bg }]}>
      <View style={[styles.pillDot, { backgroundColor: c.fg }]} />
      <ThemedText style={[styles.pillText, { color: c.fg }]}>{label}</ThemedText>
    </View>
  );
}

// ── Chips ───────────────────────────────────────────────────────────────────

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  icon?: IconName;
}

export function ChipGroup<T extends string>({
  options,
  selected,
  onToggle,
  accessibilityLabel,
}: {
  options: ChipOption<T>[];
  selected: T[];
  onToggle: (value: T) => void;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  if (needsOptionSheet(options.length)) {
    return (
      <OptionSheetField
        title={accessibilityLabel ?? "Choose options"}
        options={options.map((o) => ({
          id: o.value,
          label: o.label,
          icon: o.icon,
          disabled: o.disabled,
        }))}
        value={selected[0] ?? null}
        clearable={false}
        onChange={(id) => {
          if (id && id !== selected[0]) onToggle(id as T);
        }}
      />
    );
  }
  return (
    <View style={styles.chips} accessibilityLabel={accessibilityLabel}>
      {options.map((o) => {
        const on = selected.includes(o.value);
        return (
          <Pressable
            key={o.value}
            onPress={() => onToggle(o.value)}
            disabled={o.disabled}
            accessibilityRole="button"
            accessibilityState={{ selected: on, disabled: o.disabled }}
            accessibilityLabel={o.label}
            style={[
              styles.chip,
              {
                borderColor: on ? theme.primary : theme.border,
                backgroundColor: on ? theme.primarySurface : theme.background,
              },
              o.disabled && styles.disabled,
            ]}
          >
            {o.icon ? (
              <Ionicons name={o.icon} size={15} color={on ? theme.primary : theme.textSecondary} />
            ) : null}
            <ThemedText style={[styles.chipText, { color: on ? theme.primaryDark : theme.text }]}>
              {o.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

// ── Date field ──────────────────────────────────────────────────────────────

export function DateField({
  label,
  value,
  onChange,
  error,
  minimumDate,
  maximumDate,
}: {
  label: string;
  /** YYYY-MM-DD */
  value: string;
  onChange: (value: string) => void;
  error?: string;
  minimumDate?: Date;
  maximumDate?: Date;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const date = parseDateInput(value);
  const shown = date
    ? date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
    : "Choose a date";
  return (
    <View style={styles.dateField}>
      <ThemedText style={styles.label}>{label}</ThemedText>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        style={[
          styles.dateButton,
          {
            borderColor: error ? theme.error : theme.border,
            backgroundColor: theme.backgroundElement,
          },
        ]}
      >
        <Ionicons name="calendar-outline" size={18} color={theme.primary} />
        <ThemedText style={styles.dateText} numberOfLines={1}>
          {shown}
        </ThemedText>
      </Pressable>
      {error ? <ThemedText style={[styles.error, { color: theme.error }]}>{error}</ThemedText> : null}
      {open ? (
        <DateTimePicker
          mode="date"
          value={date ?? new Date()}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          display={Platform.OS === "ios" ? "inline" : "default"}
          onChange={(event, picked) => {
            setOpen(false);
            if (!picked || event.type === "dismissed") return;
            onChange(toDateInput(picked));
          }}
        />
      ) : null}
    </View>
  );
}

// ── Time field ──────────────────────────────────────────────────────────────

export function TimeField({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  /** HH:mm, 24-hour clock */
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const parsed = parseTimeInput(value);
  const date = new Date();
  if (parsed) {
    date.setHours(parsed.hours, parsed.minutes, 0, 0);
  }
  const shown = parsed
    ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : "Choose a time";
  return (
    <View style={styles.dateField}>
      <ThemedText style={styles.label}>{label}</ThemedText>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        style={[
          styles.dateButton,
          {
            borderColor: error ? theme.error : theme.border,
            backgroundColor: theme.backgroundElement,
          },
        ]}
      >
        <Ionicons name="time-outline" size={18} color={theme.primary} />
        <ThemedText style={styles.dateText} numberOfLines={1}>
          {shown}
        </ThemedText>
      </Pressable>
      {error ? <ThemedText style={[styles.error, { color: theme.error }]}>{error}</ThemedText> : null}
      {open ? (
        <DateTimePicker
          mode="time"
          value={date}
          display={Platform.OS === "ios" ? "spinner" : "default"}
          onChange={(event, picked) => {
            setOpen(false);
            if (!picked || event.type === "dismissed") return;
            onChange(toTimeInput(picked));
          }}
        />
      ) : null}
    </View>
  );
}

// ── Row ─────────────────────────────────────────────────────────────────────

export function ListRow({
  icon,
  title,
  subtitle,
  onPress,
  chevron = false,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  chevron?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={title}
      style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: theme.pressed }]}
    >
      <View style={[styles.listRowIcon, { backgroundColor: theme.primarySurface }]}>
        <Ionicons name={icon} size={18} color={theme.primary} />
      </View>
      <View style={styles.listRowBody}>
        <ThemedText style={TextStyles.name} numberOfLines={1}>{title}</ThemedText>
        {subtitle ? <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>{subtitle}</ThemedText> : null}
      </View>
      {chevron ? <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} /> : null}
    </Pressable>
  );
}

export function InfoRow({ label, value, style }: { label: string; value: string; style?: ViewStyle }) {
  return (
    <View style={[styles.infoRow, style]}>
      <ThemedText style={styles.infoLabel} themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText style={styles.infoValue}>{value}</ThemedText>
    </View>
  );
}

// ── Stat tile ───────────────────────────────────────────────────────────────

export function StatTile({ label, value, icon }: { label: string; value: string; icon?: IconName }) {
  const theme = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: theme.backgroundElement }]}>
      {icon ? (
        <View style={[styles.statIcon, { backgroundColor: theme.primarySurface }]}>
          <Ionicons name={icon} size={14} color={theme.primary} />
        </View>
      ) : null}
      <ThemedText style={styles.statValue} numberOfLines={1}>
        {value}
      </ThemedText>
      <ThemedText style={styles.statLabel} themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

// ── Empty state ─────────────────────────────────────────────────────────────

export function EmptyCard({
  icon,
  title,
  message,
  children,
}: {
  icon: IconName;
  title: string;
  message: string;
  children?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.empty, { backgroundColor: theme.background, borderColor: theme.border }]}>
      <View style={[styles.emptyRing, { backgroundColor: theme.primarySurface }]}>
        <View style={[styles.emptyBadge, { backgroundColor: theme.primary }]}>
          <Ionicons name={icon} size={26} color={StaticColors.white} />
        </View>
      </View>
      <ThemedText style={styles.emptyTitle}>{title}</ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.emptyMessage}>
        {message}
      </ThemedText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fill: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    minHeight: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  titleBlock: { flex: 1, paddingVertical: Spacing.one },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
  },
  flatContent: { width: "100%", maxWidth: 600, alignSelf: "center" },
  listSection: {
    marginHorizontal: Spacing.two,
    marginTop: Spacing.two,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.two + Spacing.one,
    paddingVertical: Spacing.three,
    gap: Spacing.two + Spacing.one,
  },
  listSectionHead: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  statusText: { flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 1 },
  pillButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: Spacing.three,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  tabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, alignItems: "center", paddingTop: Spacing.three - 4, minHeight: 48 },
  tabActive: { fontWeight: "700" },
  tabIndicator: { height: 3, width: 40, borderRadius: 2, marginTop: Spacing.two + 2 },
  metric: { flexBasis: "50%", flexGrow: 1, paddingVertical: Spacing.two, gap: 2 },
  tabular: { fontVariant: ["tabular-nums"] },
  section: {
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.three - 4,
  },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: Spacing.two + 2 },
  sectionIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionHeadText: { flex: 1, gap: 2 },
  sectionTitle: { fontSize: 16, lineHeight: 22, fontWeight: "700" },
  sectionSubtitle: { fontSize: 13, lineHeight: 18 },
  errorRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  error: { fontSize: 13, lineHeight: 18, flexShrink: 1 },
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
  },
  pillDot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 3,
  },
  chipText: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  disabled: { opacity: 0.4 },
  dateField: { gap: Spacing.one, flex: 1 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  dateButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    minHeight: 48,
  },
  dateText: { flexShrink: 1, fontSize: 15 },
  listRow: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.one,
  },
  listRowIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  listRowBody: { flex: 1, gap: 1 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", gap: Spacing.three },
  infoLabel: { fontSize: 14, lineHeight: 20 },
  infoValue: { fontSize: 14, lineHeight: 20, fontWeight: "600", flexShrink: 1, textAlign: "right" },
  stat: {
    flexGrow: 1,
    flexBasis: "45%",
    borderRadius: BorderRadius.md,
    padding: Spacing.three - 2,
    gap: 4,
  },
  statIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  statValue: { fontSize: 20, lineHeight: 26, fontWeight: "800", letterSpacing: -0.3 },
  statLabel: { fontSize: 12, lineHeight: 16 },
  empty: {
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.four,
    alignItems: "center",
    gap: Spacing.two,
  },
  emptyRing: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.one,
  },
  emptyBadge: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { fontSize: 18, lineHeight: 24, fontWeight: "800", textAlign: "center" },
  emptyMessage: { fontSize: 14, lineHeight: 20, textAlign: "center" },
});
