/**
 * Building blocks of the event detail screen: loading skeleton, fact rows
 * (date, place, online link), the attendee face stack, the manager buttons and
 * the sticky action bar. Kept apart from the screen so each piece can wrap at
 * large text sizes on its own and the screen only decides what to show.
 */

import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Avatar } from "@/shared/components/social/avatar";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { ProfileSummaryLite } from "../types/event-types";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

export const HERO_HEIGHT = 200;

/** Grey placeholder block used by the skeleton. */
function Bone({ style }: { style: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  return <View style={[{ backgroundColor: theme.backgroundSelected }, style]} />;
}

/** Hero, title, facts, organiser and action bar shapes while the event loads. */
export function EventDetailSkeleton() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[s.skRoot, { backgroundColor: theme.surface, paddingTop: insets.top + Spacing.two }]}
      accessibilityLabel="Loading event"
      accessibilityRole="progressbar"
    >
      <Bone style={[s.skHero, { height: HERO_HEIGHT }]} />
      <View style={s.skSheet}>
        <Bone style={[s.skLine, { width: "34%", height: 20, borderRadius: 10 }]} />
        <Bone style={[s.skLine, { width: "88%", height: 28 }]} />
        <Bone style={[s.skLine, { width: "62%", height: 28 }]} />
        <View style={[s.skCard, { backgroundColor: theme.surfaceRaised }]}>
          <View style={s.skFact}>
            <Bone style={s.skIcon} />
            <View style={s.skFactText}>
              <Bone style={[s.skLine, { width: "70%" }]} />
              <Bone style={[s.skLine, { width: "40%" }]} />
            </View>
          </View>
          <View style={s.skFact}>
            <Bone style={s.skIcon} />
            <View style={s.skFactText}>
              <Bone style={[s.skLine, { width: "55%" }]} />
              <Bone style={[s.skLine, { width: "30%" }]} />
            </View>
          </View>
        </View>
        <View style={[s.skCard, { backgroundColor: theme.surfaceRaised }]}>
          <View style={s.skFact}>
            <Bone style={[s.skIcon, { borderRadius: 20 }]} />
            <View style={s.skFactText}>
              <Bone style={[s.skLine, { width: "50%" }]} />
              <Bone style={[s.skLine, { width: "28%" }]} />
            </View>
          </View>
        </View>
        <Bone style={[s.skLine, { width: "100%" }]} />
        <Bone style={[s.skLine, { width: "94%" }]} />
        <Bone style={[s.skLine, { width: "70%" }]} />
      </View>
    </View>
  );
}

/** Day and month in a small calendar-page block. */
export function DateBadge({ day, month }: { day: string; month: string }) {
  const theme = useTheme();
  return (
    <View style={[s.dateBadge, { backgroundColor: theme.categoryEventsSubtle }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <ThemedText style={[TextStyles.tabLabel, { color: theme.categoryEvents }]}>{month}</ThemedText>
      <ThemedText style={[TextStyles.title, { color: theme.categoryEvents }]}>{day}</ThemedText>
    </View>
  );
}

/** One line of the facts card: an icon, the text, then an optional link-style action. */
export function FactRow({
  icon,
  children,
  actionLabel,
  actionIcon,
  actionDone,
  onAction,
  actionHint,
  divider = false,
}: {
  icon: IconName;
  children: React.ReactNode;
  actionLabel?: string;
  actionIcon?: IconName;
  /** Shows the action in its success state (e.g. already in the calendar). */
  actionDone?: boolean;
  onAction?: () => void;
  actionHint?: string;
  /** Hairline above the row (every row but the first). */
  divider?: boolean;
}) {
  const theme = useTheme();
  const tone = actionDone ? theme.success : theme.textBrand;
  return (
    <View style={[s.fact, divider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.borderDefault }]}>
      <Ionicons name={icon} size={22} color={theme.textSecondary} style={s.factIcon} />
      <View style={s.factBody}>
        {children}
        {actionLabel && onAction ? (
          <Pressable
            onPress={onAction}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            accessibilityHint={actionHint}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            style={({ pressed }) => [s.factAction, { opacity: pressed ? 0.7 : 1 }]}
          >
            {actionIcon ? <Ionicons name={actionDone ? "checkmark-circle" : actionIcon} size={15} color={tone} /> : null}
            <ThemedText style={[TextStyles.labelSmall, { color: tone }]}>{actionLabel}</ThemedText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** Up to five overlapping avatars of people who answered, with "+N" for the rest. */
export function AttendeeStack({
  people,
  total,
}: {
  people: ProfileSummaryLite[];
  total: number;
}) {
  const theme = useTheme();
  const shown = people.slice(0, 5);
  if (shown.length === 0) return null;
  const extra = Math.max(total - shown.length, 0);
  return (
    <View style={s.stack} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shown.map((p, i) => (
        <View key={p.id} style={[s.stackItem, i > 0 && s.stackOverlap]}>
          <Avatar
            name={p.displayName ?? p.username}
            mediaId={p.avatarMediaId}
            userId={p.id}
            size={32}
            ring
          />
        </View>
      ))}
      {extra > 0 ? (
        <View style={[s.stackItem, s.stackOverlap, s.stackMore, { backgroundColor: theme.backgroundSelected, borderColor: theme.background }]}>
          <ThemedText style={TextStyles.tabLabel} themeColor="textSecondary">
            +{extra > 99 ? "99" : extra}
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

export function ManageBtn({
  label,
  icon,
  onPress,
  danger,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
  danger?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        s.manageBtn,
        { backgroundColor: danger ? theme.dangerSubtle : theme.backgroundElement, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <Ionicons name={icon} size={16} color={danger ? theme.danger : theme.text} />
      <ThemedText style={[TextStyles.labelSmall, danger && { color: theme.danger }]}>{label}</ThemedText>
    </Pressable>
  );
}

/** Sticky container at the bottom of the screen: an error line above the content. */
export function ActionBar({
  error,
  children,
}: {
  error?: string | null;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        s.bar,
        {
          backgroundColor: theme.background,
          borderTopColor: theme.borderSubtle,
          paddingBottom: Math.max(insets.bottom, Spacing.two),
        },
      ]}
    >
      {error ? (
        <ThemedText accessibilityRole="alert" style={[TextStyles.caption, { color: theme.danger }]}>
          {error}
        </ThemedText>
      ) : null}
      <View style={s.barRow}>{children}</View>
    </View>
  );
}

/** Text block on the left of the bar. */
export function BarText({
  top,
  bottom,
  tone = "neutral",
}: {
  top: string;
  bottom?: string | null;
  tone?: "neutral" | "success" | "warning";
}) {
  const color = useToneInk(tone);
  return (
    <View style={s.barText}>
      <ThemedText style={[TextStyles.headline, { color }]}>{top}</ThemedText>
      {bottom ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {bottom}
        </ThemedText>
      ) : null}
    </View>
  );
}

function useToneInk(tone: "neutral" | "success" | "warning"): string {
  const theme = useTheme();
  return tone === "success" ? theme.success : tone === "warning" ? theme.warning : theme.text;
}

/** Pill button for the bar; 52pt tall, wraps its label instead of clipping it. */
export function BarButton({
  label,
  onPress,
  busy,
  disabled,
  tone = "brand",
  selected,
  icon,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  tone?: "brand" | "outline";
  selected?: boolean;
  icon?: IconName;
  accessibilityHint?: string;
}) {
  const theme = useTheme();
  const inactive = disabled || busy;
  const filled = tone === "brand";
  const bg = filled ? (disabled ? theme.selected : theme.brand) : selected ? theme.brandSubtle : "transparent";
  const ink = filled ? (disabled ? theme.textSecondary : theme.textOnBrand) : selected ? theme.textOnBrandSubtle : theme.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled, busy: !!busy, selected: selected ?? undefined }}
      style={({ pressed }) => [
        s.barBtn,
        { backgroundColor: bg, borderColor: filled ? bg : selected ? theme.brand : theme.borderStrong },
        { opacity: pressed && !inactive ? 0.88 : 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={ink} />
      ) : (
        <View style={s.barBtnInner}>
          {icon ? <Ionicons name={icon} size={18} color={ink} /> : null}
          <ThemedText style={[TextStyles.button, s.barBtnLabel, { color: ink }]}>{label}</ThemedText>
        </View>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  skRoot: { flex: 1 },
  skHero: { marginHorizontal: Spacing.three, borderRadius: BorderRadius.xl },
  skSheet: { padding: Spacing.three, gap: Spacing.three },
  skLine: { height: 14, borderRadius: 7 },
  skCard: { borderRadius: BorderRadius.lg, padding: Spacing.three, gap: Spacing.three },
  skFact: { flexDirection: "row", alignItems: "center", gap: Spacing.three },
  skFactText: { flex: 1, gap: 8 },
  skIcon: { width: 44, height: 44, borderRadius: 12 },
  dateBadge: {
    width: 52,
    height: 56,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  fact: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 14 },
  factIcon: { marginTop: 1 },
  factBody: { flex: 1, gap: 2, justifyContent: "center" },
  factAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    minHeight: 28,
  },
  stack: { flexDirection: "row", alignItems: "center", paddingVertical: 2 },
  stackItem: { borderRadius: 18 },
  stackOverlap: { marginLeft: -10 },
  stackMore: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
  },
  manageBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.md,
    paddingHorizontal: 14,
    minHeight: 44,
  },
  bar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
  },
  // Wraps: at large text the buttons drop under the text instead of squeezing it.
  barRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  barText: { flexGrow: 1, flexShrink: 1, flexBasis: 120, gap: 2 },
  barBtn: {
    flexGrow: 1,
    minHeight: 52,
    minWidth: 120,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: 8,
  },
  barBtnInner: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  barBtnLabel: { textAlign: "center", flexShrink: 1 },
});
