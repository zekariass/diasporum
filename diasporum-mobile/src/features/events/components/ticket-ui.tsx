/**
 * Small shared pieces for the ticketing screens: status chip, money summary
 * row, countdown pill, notice banner and the QR ticket card. Everything reads
 * colors from useTheme so light/dark both work, and every row wraps at large
 * text sizes instead of clipping.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import QRCode from "react-native-qrcode-svg";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Fonts, StaticColors } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { IssuedTicket } from "../types/ticket-types";
import { deviceTimezone, formatEventDate } from "../utils/event-time";
import {
  formatCountdown,
  isTicketLive,
  ticketStatusLabel,
  ticketStatusNote,
  ticketStatusTone,
  type StatusTone,
} from "../utils/ticket-order-state";

export function useToneColors(tone: StatusTone): { fg: string; bg: string } {
  const theme = useTheme();
  switch (tone) {
    case "success":
      return { fg: theme.success, bg: theme.successSurface };
    case "warning":
      return { fg: theme.warning, bg: theme.warningSurface };
    case "error":
      return { fg: theme.error, bg: theme.errorSurface };
    case "info":
      return { fg: theme.info, bg: theme.infoSurface };
    default:
      return { fg: theme.textSecondary, bg: theme.backgroundSelected };
  }
}

export function StatusChip({ label, tone }: { label: string; tone: StatusTone }) {
  const c = useToneColors(tone);
  return (
    <View style={[s.chip, { backgroundColor: c.bg }]}>
      <ThemedText style={[s.chipText, { color: c.fg }]}>{label}</ThemedText>
    </View>
  );
}

const TONE_ICONS: Record<StatusTone, React.ComponentProps<typeof Ionicons>["name"]> = {
  success: "checkmark-circle",
  warning: "time-outline",
  error: "alert-circle",
  info: "information-circle",
  neutral: "information-circle-outline",
};

/** A tinted note with an icon (payment pending, refund state, cancelled event ...). */
export function NoticeBanner({
  tone,
  title,
  message,
  icon,
}: {
  tone: StatusTone;
  title?: string;
  message: string;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
}) {
  const c = useToneColors(tone);
  return (
    <View style={[s.banner, { backgroundColor: c.bg }]} accessibilityRole={tone === "error" ? "alert" : undefined}>
      <Ionicons name={icon ?? TONE_ICONS[tone]} size={20} color={c.fg} style={s.bannerIcon} />
      <View style={s.bannerBody}>
        {title ? <ThemedText style={[TextStyles.name, { color: c.fg }]}>{title}</ThemedText> : null}
        <ThemedText style={[TextStyles.secondary, { color: c.fg }]}>{message}</ThemedText>
      </View>
    </View>
  );
}

export function SummaryRow({
  label,
  value,
  emphasis,
  note,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
  note?: string | null;
}) {
  return (
    <View style={s.summaryRow}>
      <View style={s.summaryLabelCol}>
        <ThemedText
          style={emphasis ? s.summaryTotalLabel : s.summaryLabel}
          themeColor={emphasis ? "text" : "textSecondary"}
        >
          {label}
        </ThemedText>
        {note ? (
          <ThemedText style={s.summaryNote} themeColor="textMuted">
            {note}
          </ThemedText>
        ) : null}
      </View>
      <ThemedText style={emphasis ? s.summaryTotalValue : s.summaryValue}>{value}</ThemedText>
    </View>
  );
}

/** "Held for 12:34" pill; turns red in the final minute. */
export function CountdownPill({ seconds, prefix }: { seconds: number; prefix: string }) {
  const theme = useTheme();
  const urgent = seconds <= 60;
  return (
    <View
      style={[s.countdown, { backgroundColor: urgent ? theme.errorSurface : theme.warningSurface }]}
      accessibilityRole="timer"
      accessibilityLabel={`${prefix} ${formatCountdown(seconds)}`}
    >
      <Ionicons name="time-outline" size={16} color={urgent ? theme.error : theme.warning} />
      <ThemedText style={[s.countdownText, { color: urgent ? theme.error : theme.warning }]}>
        {prefix} {formatCountdown(seconds)}
      </ThemedText>
    </View>
  );
}

/** Grey card shapes shown while orders or tickets load. */
export function TicketSkeleton({ count = 2, label = "Loading" }: { count?: number; label?: string }) {
  const theme = useTheme();
  const bone = { backgroundColor: theme.backgroundSelected };
  return (
    <View style={s.skeletonList} accessibilityRole="progressbar" accessibilityLabel={label}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[s.skeletonCard, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <View style={[s.skeletonLine, bone, { width: "45%", height: 18 }]} />
          <View style={[s.skeletonLine, bone, { width: "70%" }]} />
          <View style={[s.skeletonLine, bone, { width: "35%" }]} />
        </View>
      ))}
    </View>
  );
}

/**
 * Wallet ticket: a scannable QR while the ticket is valid; otherwise a plain
 * "can't be used" panel (a refunded or cancelled ticket never shows a code
 * that looks usable). The readable ticket code is always shown as a fallback.
 */
export function TicketCard({
  ticket,
  onPress,
  qrSize = 132,
}: {
  ticket: IssuedTicket;
  onPress?: () => void;
  qrSize?: number;
}) {
  const theme = useTheme();
  const live = isTicketLive(ticket.status);
  const note = ticketStatusNote(ticket.status);
  const interactive = Boolean(onPress) && live;
  return (
    <Pressable
      onPress={onPress}
      disabled={!interactive}
      accessibilityRole={interactive ? "button" : "summary"}
      accessibilityLabel={`${ticket.ticketTypeName} ticket ${ticket.ticketCode}, ${ticketStatusLabel(ticket.status)}`}
      accessibilityHint={interactive ? "Opens a larger code to scan" : undefined}
      style={({ pressed }) => [
        s.ticket,
        { backgroundColor: theme.background, borderColor: theme.border, opacity: pressed ? 0.93 : live ? 1 : 0.9 },
      ]}
    >
      <View style={s.ticketTop}>
        <View style={s.ticketHeadCol}>
          <ThemedText style={s.ticketType}>{ticket.ticketTypeName}</ThemedText>
          <ThemedText style={s.ticketWhen} themeColor="textSecondary">
            {formatEventDate(ticket.eventStartsAt, deviceTimezone())}
          </ThemedText>
          {ticket.holderName ? (
            <ThemedText style={s.ticketWhen} themeColor="textSecondary">
              {ticket.holderName}
            </ThemedText>
          ) : null}
        </View>
        <StatusChip label={ticketStatusLabel(ticket.status)} tone={ticketStatusTone(ticket.status)} />
      </View>

      {/* Perforation */}
      <View style={[s.perforation, { borderColor: theme.border }]} />

      <View style={s.qrRow}>
        {live ? (
          // A QR needs a light background and dark modules to scan, in dark mode too.
          <View style={s.qrBox}>
            <QRCode
              value={ticket.qrPayload}
              size={qrSize}
              backgroundColor={StaticColors.white}
              color={StaticColors.black}
            />
          </View>
        ) : (
          <View style={[s.inactive, { backgroundColor: theme.backgroundSelected }]}>
            <Ionicons
              name={ticket.status === "CHECKED_IN" ? "checkmark-circle-outline" : "close-circle-outline"}
              size={32}
              color={theme.textSecondary}
            />
            <ThemedText style={[TextStyles.secondary, s.inactiveText]} themeColor="textSecondary">
              {note ?? "This ticket can't be used."}
            </ThemedText>
          </View>
        )}
        <ThemedText
          style={[s.code, { fontFamily: Fonts.mono }, !live && s.codeInactive]}
          themeColor={live ? "text" : "textMuted"}
          selectable
        >
          {ticket.ticketCode}
        </ThemedText>
        {interactive ? (
          <ThemedText style={s.tapHint} themeColor="textMuted">
            Tap to enlarge
          </ThemedText>
        ) : null}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  chip: { borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 4, alignSelf: "flex-start" },
  chipText: { ...TextStyles.badge, fontSize: 12, lineHeight: 16 },
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.two,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
  },
  bannerIcon: { marginTop: 1 },
  bannerBody: { flex: 1, gap: 2 },
  summaryRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: Spacing.three, paddingVertical: 6 },
  summaryLabelCol: { flex: 1, gap: 2 },
  summaryLabel: { fontSize: 15, lineHeight: 20 },
  summaryNote: { fontSize: 12, lineHeight: 16 },
  summaryValue: { fontSize: 15, fontWeight: "600", lineHeight: 20, flexShrink: 0, textAlign: "right" },
  summaryTotalLabel: { fontSize: 17, fontWeight: "800", lineHeight: 22 },
  summaryTotalValue: { fontSize: 19, fontWeight: "800", lineHeight: 24, flexShrink: 0, textAlign: "right" },
  countdown: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  countdownText: { flexShrink: 1, fontSize: 14, fontWeight: "800", lineHeight: 18, fontVariant: ["tabular-nums"] },
  ticket: {
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.three,
    padding: Spacing.three,
  },
  ticketTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: Spacing.two },
  ticketHeadCol: { flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: 2 },
  ticketType: { fontSize: 18, fontWeight: "800", lineHeight: 23 },
  ticketWhen: { fontSize: 14, lineHeight: 19 },
  perforation: { borderTopWidth: 1, borderStyle: "dashed", marginVertical: Spacing.three },
  qrRow: { alignItems: "center", gap: Spacing.two },
  qrBox: { padding: 10, backgroundColor: StaticColors.white, borderRadius: BorderRadius.md },
  inactive: {
    alignSelf: "stretch",
    alignItems: "center",
    gap: Spacing.two,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
  },
  inactiveText: { textAlign: "center" },
  code: { fontSize: 16, fontWeight: "700", letterSpacing: 1.5, textAlign: "center" },
  codeInactive: { textDecorationLine: "line-through" },
  tapHint: { fontSize: 12 },
  skeletonList: { gap: Spacing.two, paddingHorizontal: Spacing.three, paddingTop: Spacing.two },
  skeletonCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: 12,
  },
  skeletonLine: { height: 12, borderRadius: 6 },
});
