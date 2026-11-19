/**
 * Small building blocks shared by the advertiser screens: screen shell,
 * section card, status pill, option chips, date field, stat tile and empty
 * state.
 */

import React, { useState } from "react";
import {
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
import { NavDrawerButton } from "@/core/navigation/nav-drawer-button";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { StatusTone } from "../utils/campaign-status";
import { parseDateInput, toDateInput } from "../utils/campaign-form";

export type IconName = React.ComponentProps<typeof Ionicons>["name"];

// ── Shell ───────────────────────────────────────────────────────────────────

export function AdsShell({
  title,
  subtitle,
  children,
  backFallback = "/(app)/ads",
  scroll = true,
}: {
  title: string;
  /** Small caption under the title. */
  subtitle?: string;
  children: React.ReactNode;
  backFallback?: string;
  scroll?: boolean;
}) {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(backFallback as never);
  };
  return (
    <View style={[styles.root, { backgroundColor: theme.backgroundElement }]}>
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + Spacing.two,
            backgroundColor: theme.background,
            borderBottomColor: theme.border,
          },
        ]}
      >
        <Pressable
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
          style={[styles.backButton, { borderColor: theme.border, backgroundColor: theme.background }]}
        >
          <Ionicons name="chevron-back" size={20} color={theme.text} />
        </Pressable>
        <View style={styles.titleBlock}>
          <ThemedText style={styles.title} numberOfLines={1} accessibilityRole="header">
            {title}
          </ThemedText>
          {subtitle ? (
            <ThemedText style={styles.subtitle} themeColor="textSecondary" numberOfLines={1}>
              {subtitle}
            </ThemedText>
          ) : null}
        </View>
        <NavDrawerButton />
      </View>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.five }]}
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
  const theme = useTheme();
  const colors: Record<StatusTone, { bg: string; fg: string }> = {
    neutral: { bg: theme.backgroundSelected, fg: theme.textSecondary },
    info: { bg: theme.primarySurface, fg: theme.primaryDark },
    success: { bg: theme.successSurface, fg: theme.success },
    warning: { bg: theme.warningSurface, fg: theme.warning },
    danger: { bg: theme.errorSurface, fg: theme.error },
  };
  const c = colors[tone];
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
}: {
  label: string;
  /** YYYY-MM-DD */
  value: string;
  onChange: (value: string) => void;
  error?: string;
  minimumDate?: Date;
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

// ── Row ─────────────────────────────────────────────────────────────────────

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
          <Ionicons name={icon} size={26} color="#FFFFFF" />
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
    gap: Spacing.two + 4,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  titleBlock: { flex: 1 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: "800", letterSpacing: -0.3 },
  subtitle: { fontSize: 12, lineHeight: 16 },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
  },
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
