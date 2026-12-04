/**
 * Small shared pieces for the ticketing screens: status chip, money summary
 * row, countdown pill and the QR ticket card. Everything reads colors from
 * useTheme so light/dark both work.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import QRCode from "react-native-qrcode-svg";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Fonts, StaticColors, type ThemeTokens } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { IssuedTicket } from "../types/ticket-types";
import { deviceTimezone, formatEventDate } from "../utils/event-time";
import {
  formatCountdown,
  ticketStatusLabel,
  ticketStatusTone,
  type StatusTone,
} from "../utils/ticket-order-state";
import { useThemedStyles } from '@/hooks/use-themed-styles';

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
  const s = useThemedStyles(createS);
  const c = useToneColors(tone);
  return (
    <View style={[s.chip, { backgroundColor: c.bg }]}>
      <ThemedText style={[s.chipText, { color: c.fg }]}>{label}</ThemedText>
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
  const s = useThemedStyles(createS);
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
  const s = useThemedStyles(createS);
  const theme = useTheme();
  const urgent = seconds <= 60;
  return (
    <View
      style={[s.countdown, { backgroundColor: urgent ? theme.errorSurface : theme.warningSurface }]}
      accessibilityRole="timer"
      accessibilityLabel={`${prefix} ${formatCountdown(seconds)}`}
    >
      <Ionicons name="time-outline" size={15} color={urgent ? theme.error : theme.warning} />
      <ThemedText style={[s.countdownText, { color: urgent ? theme.error : theme.warning }]}>
        {prefix} {formatCountdown(seconds)}
      </ThemedText>
    </View>
  );
}

/** Wallet ticket: QR (payload), human-readable code fallback, status chip. */
export function TicketCard({
  ticket,
  onPress,
  qrSize = 132,
}: {
  ticket: IssuedTicket;
  onPress?: () => void;
  qrSize?: number;
}) {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  const usable = ticket.status === "VALID";
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={`${ticket.ticketTypeName} ticket ${ticket.ticketCode}, ${ticketStatusLabel(ticket.status)}`}
      style={({ pressed }) => [
        s.ticket,
        { backgroundColor: theme.background, borderColor: theme.border, opacity: pressed ? 0.93 : 1 },
      ]}
    >
      <View style={s.ticketTop}>
        <View style={s.ticketHeadCol}>
          <ThemedText style={s.ticketType} numberOfLines={1}>
            {ticket.ticketTypeName}
          </ThemedText>
          <ThemedText style={s.ticketWhen} themeColor="textSecondary" numberOfLines={1}>
            {formatEventDate(ticket.eventStartsAt, deviceTimezone())}
          </ThemedText>
          {ticket.holderName ? (
            <ThemedText style={s.ticketWhen} themeColor="textSecondary" numberOfLines={1}>
              {ticket.holderName}
            </ThemedText>
          ) : null}
        </View>
        <StatusChip label={ticketStatusLabel(ticket.status)} tone={ticketStatusTone(ticket.status)} />
      </View>

      {/* Perforation */}
      <View style={[s.perforation, { borderColor: theme.border }]} />

      <View style={s.qrRow}>
        <View style={[s.qrBox, !usable && s.qrDimmed]}>
          <QRCode value={ticket.qrPayload} size={qrSize} backgroundColor={theme.surfaceRaised} color={StaticColors.black} />
        </View>
        <ThemedText style={[s.code, { fontFamily: Fonts.mono }]} selectable>
          {ticket.ticketCode}
        </ThemedText>
        {onPress ? (
          <ThemedText style={s.tapHint} themeColor="textMuted">
            Tap to enlarge
          </ThemedText>
        ) : null}
      </View>
    </Pressable>
  );
}

const createS = (theme: ThemeTokens) => StyleSheet.create({
  chip: { borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 4, alignSelf: "flex-start" },
  chipText: { fontSize: 12, fontWeight: "800", lineHeight: 15 },
  summaryRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: Spacing.three, paddingVertical: 6 },
  summaryLabelCol: { flex: 1, gap: 2 },
  summaryLabel: { fontSize: 15, lineHeight: 20 },
  summaryNote: { fontSize: 12, lineHeight: 16 },
  summaryValue: { fontSize: 15, fontWeight: "600", lineHeight: 20 },
  summaryTotalLabel: { fontSize: 17, fontWeight: "800", lineHeight: 22 },
  summaryTotalValue: { fontSize: 19, fontWeight: "800", lineHeight: 24 },
  countdown: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 12,
    paddingVertical: 7,
    alignSelf: "flex-start",
  },
  countdownText: { fontSize: 14, fontWeight: "800", lineHeight: 18, fontVariant: ["tabular-nums"] },
  ticket: {
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.three,
    padding: Spacing.three,
  },
  ticketTop: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  ticketHeadCol: { flex: 1, gap: 2 },
  ticketType: { fontSize: 18, fontWeight: "800", lineHeight: 23 },
  ticketWhen: { fontSize: 14, lineHeight: 19 },
  perforation: { borderTopWidth: 1, borderStyle: "dashed", marginVertical: Spacing.three },
  qrRow: { alignItems: "center", gap: Spacing.two },
  qrBox: { padding: 10, backgroundColor: theme.surfaceRaised, borderRadius: BorderRadius.md },
  qrDimmed: { opacity: 0.35 },
  code: { fontSize: 16, fontWeight: "700", letterSpacing: 1.5 },
  tapHint: { fontSize: 12 },
});
