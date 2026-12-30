/**
 * EventCard — three layouts sharing one data model:
 *  - "hero" (default; featured / saved / my events): banner with a date chip
 *    and save button, community, title, when, where, then price or attendance
 *    with a status pill (Figma "Event Card").
 *  - "row": date tile beside the title, when and where (Figma "Reference Card").
 *  - "compact": cover thumbnail on the left (profile Events tab).
 *
 * A price is shown only for ticketed events, from the server's ticket summary.
 * Events without ticketing make no price claim.
 */

import React from "react";
import { Pressable, Share, StyleSheet, View, type AccessibilityActionEvent } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { type ThemeTokens } from '@/constants/theme';
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import type { EventItem, RsvpStatus } from "../types/event-types";
import { formatAmount } from "@/features/billing/utils/billing-format";
import {
  countsSummary,
  eventDayBadge,
  eventExpired,
  formatEventDate,
  formatEventShortWithZone,
} from "../utils/event-time";
import { TextStyles } from "@/shared/theme/text-styles";
import { EventCover } from "./event-cover";
import { eventShareUrl } from "@/core/linking/share-links";

const RSVP_LABEL: Record<RsvpStatus, string> = {
  GOING: "Going",
  INTERESTED: "Interested",
  NOT_GOING: "Not going",
  WAITLISTED: "Waitlisted",
};

interface Props {
  item: EventItem;
  onPress: (eventId: string) => void;
  /** Called with the desired new saved state; parent owns the mutation. */
  onToggleSave?: (eventId: string, saved: boolean) => void;
  variant?: "hero" | "row" | "compact";
}

/** "Few spots left" — capacity nearly full or already waitlisting. */
export function hasFewSpotsLeft(item: EventItem): boolean {
  const e = item.event;
  return (
    e.cancelledAt === null &&
    e.capacity !== null &&
    e.capacity > 0 &&
    (item.counts.waitlisted > 0 || item.counts.going / e.capacity >= 0.8)
  );
}

export async function shareEvent(e: EventItem["event"]) {
  try {
    await Share.share({
      message: `${e.title} — ${formatEventDate(e.startsAt, e.timezone)}\n${eventShareUrl(e.id)}`,
    });
  } catch {
    // User dismissed the sheet — not an error.
  }
}

/** "Free" or "From £15.00"; null for events without ticket types. */
export function eventPriceLabel(item: EventItem): string | null {
  const t = item.tickets;
  if (!t) return null;
  return t.priceFrom === 0 ? "Free" : `From ${formatAmount(t.priceFrom, t.currencyCode)}`;
}

/** Cancelled or already over — nothing here can be joined any more. */
export function eventIsClosed(item: EventItem): boolean {
  return item.event.cancelledAt !== null || eventExpired(item.event);
}

/** One sentence for screen readers: what, when, where, price and state. */
export function eventAccessibilityLabel(item: EventItem): string {
  const e = item.event;
  const price = eventIsClosed(item) ? null : eventPriceLabel(item);
  const status = eventStatus(item);
  return [
    `${e.title} event, ${formatEventDate(e.startsAt, e.timezone)}`,
    placeLabel(e),
    price,
    status?.label,
    item.counts.attending > 0 ? `${item.counts.attending} attending` : null,
    item.saved ? "Saved" : null,
  ]
    .filter(Boolean)
    .join(". ");
}

type PillTone = "warning" | "danger" | "neutral" | "brand";

/** The one status worth a pill, most important first. */
export function eventStatus(item: EventItem): { label: string; tone: PillTone } | null {
  if (item.event.cancelledAt !== null) return { label: "Cancelled", tone: "danger" };
  if (item.event.status === "DRAFT") return { label: "Draft", tone: "neutral" };
  if (eventExpired(item.event)) return { label: "Ended", tone: "neutral" };
  if (item.soldOut) return { label: "Sold out", tone: "neutral" };
  if (item.myRsvp) return { label: RSVP_LABEL[item.myRsvp], tone: "brand" };
  if (item.tickets?.fewLeft) return { label: "Selling fast", tone: "warning" };
  if (hasFewSpotsLeft(item)) return { label: "Few spots left", tone: "warning" };
  return null;
}

function StatusPill({ item }: { item: EventItem }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const status = eventStatus(item);
  if (!status) return null;
  const colors = {
    warning: { bg: theme.warningSubtle, fg: theme.warning },
    danger: { bg: theme.dangerSubtle, fg: theme.danger },
    neutral: { bg: theme.backgroundSelected, fg: theme.textSecondary },
    brand: { bg: theme.brandSubtle, fg: theme.brand },
  }[status.tone];
  return (
    <View style={[styles.pill, { backgroundColor: colors.bg }]}>
      {status.tone === "warning" ? <View style={[styles.pillDot, { backgroundColor: colors.fg }]} /> : null}
      <ThemedText style={[TextStyles.tabLabel, { color: colors.fg }]}>{status.label}</ThemedText>
    </View>
  );
}

function MetaRow({
  icon,
  text,
  lines = 1,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  text: string;
  lines?: number;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={styles.metaRow}>
      <Ionicons name={icon} size={14} color={theme.textSecondary} style={styles.metaIcon} />
      <ThemedText style={[TextStyles.secondary, styles.flexShrink]} themeColor="textSecondary" numberOfLines={lines}>
        {text}
      </ThemedText>
    </View>
  );
}

function placeLabel(e: EventItem["event"]): string {
  return e.eventMode === "ONLINE_EXTERNAL" ? "Online" : (e.locationName ?? "Location TBA");
}

function Actions({
  item,
  onToggleSave,
  size,
}: {
  item: EventItem;
  onToggleSave?: Props["onToggleSave"];
  size: number;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const e = item.event;
  return (
    <View style={styles.actions}>
      {e.status !== "DRAFT" && (
        <Pressable
          onPress={() => void shareEvent(e)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Share event"
        >
          <Ionicons name="share-social-outline" size={size} color={theme.text} />
        </Pressable>
      )}
      {onToggleSave && (
        <Pressable
          onPress={() => onToggleSave(e.id, !item.saved)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={item.saved ? "Remove from saved events" : "Save event"}
        >
          <Ionicons
            name={item.saved ? "bookmark" : "bookmark-outline"}
            size={size}
            color={item.saved ? theme.brand : theme.text}
          />
        </Pressable>
      )}
    </View>
  );
}

function Tags({
  item,
  soldOutTag = false,
}: {
  item: EventItem;
  soldOutTag?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const cancelled = item.event.cancelledAt !== null;
  const isDraft = item.event.status === "DRAFT";
  const ended = !cancelled && !isDraft && eventExpired(item.event);
  const soldOut = soldOutTag && item.soldOut && !cancelled && !ended;
  if (!item.category && !cancelled && !isDraft && !ended && !item.myRsvp && !soldOut) {
    return null;
  }
  return (
    <View style={styles.tagRow}>
      {item.category && (
        <View style={[styles.tag, { backgroundColor: theme.brandSubtle }]}>
          <ThemedText style={[styles.tagText, { color: theme.brand }]}>
            {item.category.displayName}
          </ThemedText>
        </View>
      )}
      {cancelled && (
        <View style={[styles.tag, { backgroundColor: theme.errorSurface }]}>
          <ThemedText style={[styles.tagText, { color: theme.error }]}>Cancelled</ThemedText>
        </View>
      )}
      {isDraft && (
        <View style={[styles.tag, { backgroundColor: theme.backgroundSelected }]}>
          <ThemedText style={styles.tagText} themeColor="textSecondary">
            Draft
          </ThemedText>
        </View>
      )}
      {ended && (
        <View style={[styles.tag, { backgroundColor: theme.backgroundSelected }]}>
          <ThemedText style={styles.tagText} themeColor="textSecondary">
            Ended
          </ThemedText>
        </View>
      )}
      {item.myRsvp && !cancelled && (
        <View style={[styles.tag, { backgroundColor: theme.brandSubtle }]}>
          <ThemedText style={[styles.tagText, { color: theme.brand }]}>
            {RSVP_LABEL[item.myRsvp]}
          </ThemedText>
        </View>
      )}
      {soldOut && (
        <View style={[styles.tag, { backgroundColor: theme.errorSurface }]}>
          <ThemedText style={[styles.tagText, { color: theme.error }]}>
            Sold out
          </ThemedText>
        </View>
      )}
    </View>
  );
}

export function EventCard({ item, onPress, onToggleSave, variant = "hero" }: Props) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const e = item.event;
  const when = formatEventDate(e.startsAt, e.timezone);
  const counts = countsSummary(item.counts.attending, item.counts.interested, item.counts.waitlisted);
  const tile = eventDayBadge(e.startsAt, e.timezone);
  const capacity = e.capacity !== null ? ` · ${e.capacity} spots` : "";

  if (variant === "compact") {
    return (
      <Pressable
        onPress={() => onPress(e.id)}
        accessibilityRole="button"
        accessibilityLabel={eventAccessibilityLabel(item)}
        accessibilityHint="Opens the event"
        style={({ pressed }) => [
          styles.compactCard,
          { borderColor: theme.border, backgroundColor: theme.background, opacity: pressed ? 0.92 : 1 },
        ]}
      >
        <View style={styles.compactCoverWrap}>
          <EventCover eventId={e.id} coverMediaId={e.coverMediaId} style={styles.compactCover} />
        </View>
        <View style={styles.compactBody}>
          <ThemedText style={[styles.compactDate, { color: theme.brand }]} numberOfLines={1}>
            {when}
          </ThemedText>
          <View style={styles.titleRow}>
            <ThemedText style={styles.compactTitle} numberOfLines={2}>
              {e.title}
            </ThemedText>
            <Actions item={item} onToggleSave={onToggleSave} size={19} />
          </View>
          <ThemedText style={styles.meta} themeColor="textSecondary" numberOfLines={1}>
            {placeLabel(e)}
          </ThemedText>
          <ThemedText style={styles.counts} themeColor="textSecondary" numberOfLines={1}>
            {counts}
            {capacity}
          </ThemedText>
          <Tags item={item} soldOutTag />
        </View>
      </Pressable>
    );
  }

  const closed = eventIsClosed(item);
  // No price claim on an event that is over or cancelled.
  const price = closed ? null : eventPriceLabel(item);
  const short = formatEventShortWithZone(e.startsAt, e.timezone);
  const open = () => onPress(e.id);
  const label = eventAccessibilityLabel(item);
  const dim = closed ? 0.72 : 1;

  // The card is one accessible element, which hides the nested save button
  // from VoiceOver; offer save / unsave as an action on the card.
  const saveAction = onToggleSave
    ? {
        accessibilityActions: [{ name: "toggleSave", label: item.saved ? "Remove from saved events" : "Save event" }],
        onAccessibilityAction: (event: AccessibilityActionEvent) => {
          if (event.nativeEvent.actionName === "toggleSave") onToggleSave(item.event.id, !item.saved);
        },
      }
    : {};

  if (variant === "row") {
    const status = eventStatus(item);
    const summary = [
      price,
      item.counts.attending > 0 || (!price && !closed) ? `${item.counts.attending} attending` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Opens the event"
        {...saveAction}
        style={({ pressed }) => [
          styles.rowCard,
          { backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle, opacity: pressed ? 0.92 : dim },
        ]}
      >
        <View style={[styles.rowDate, { backgroundColor: theme.categoryEventsSubtle }]}>
          <ThemedText style={[TextStyles.tabLabel, { color: theme.categoryEvents }]}>{tile.month}</ThemedText>
          <ThemedText style={[TextStyles.title, { color: theme.categoryEvents }]}>{tile.day}</ThemedText>
        </View>
        <View style={styles.rowText}>
          <ThemedText style={TextStyles.name} numberOfLines={2}>{e.title}</ThemedText>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={3}>
            {placeLabel(e)} · {short}
          </ThemedText>
          {summary || status ? (
            <View style={styles.rowSummary}>
              {summary ? <ThemedText style={TextStyles.labelSmall}>{summary}</ThemedText> : null}
              {status ? <StatusPill item={item} /> : null}
            </View>
          ) : null}
        </View>
        {onToggleSave ? (
          <SaveToggle item={item} onToggleSave={onToggleSave} />
        ) : (
          <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
        )}
      </Pressable>
    );
  }

  const host = e.visibilityScope === "COUNTRY" ? "Country-wide" : item.communityName;
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the event"
      {...saveAction}
      style={({ pressed }) => [
        styles.heroCard,
        { backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle, opacity: pressed ? 0.94 : dim },
      ]}
    >
      <View style={styles.heroCoverWrap}>
        <EventCover eventId={e.id} coverMediaId={e.coverMediaId} style={styles.heroCover} />
        <View style={[styles.dateTile, { backgroundColor: theme.surfaceRaised }]} testID="event-date-tile">
          <ThemedText style={[TextStyles.tabLabel, { color: theme.categoryEvents }]}>{tile.month}</ThemedText>
          <ThemedText style={TextStyles.title}>{tile.day}</ThemedText>
        </View>
        {onToggleSave ? (
          <View style={styles.saveButton}>
            <SaveToggle item={item} onToggleSave={onToggleSave} overlay />
          </View>
        ) : null}
      </View>
      <View style={styles.heroBody}>
        {host ? (
          <ThemedText style={[TextStyles.labelSmall, { color: theme.categoryEvents }]} numberOfLines={1}>
            {host}
          </ThemedText>
        ) : null}
        <ThemedText style={[TextStyles.headline, styles.heroTitle]} numberOfLines={2}>{e.title}</ThemedText>
        <MetaRow
          icon={e.eventMode === "ONLINE_EXTERNAL" ? "globe-outline" : "location-outline"}
          text={placeLabel(e)}
          lines={2}
        />
        <MetaRow icon="time-outline" text={short} />
        {price && item.counts.attending > 0 ? (
          <MetaRow icon="people-outline" text={`${item.counts.attending} attending`} />
        ) : null}
        <View style={[styles.heroFooter, { borderTopColor: theme.borderSubtle }]}>
          <ThemedText style={[TextStyles.name, styles.flexShrink]}>{price ?? counts}</ThemedText>
          <StatusPill item={item} />
        </View>
      </View>
    </Pressable>
  );
}

/** Bookmark toggle; `overlay` gives it a raised round backing for use over a cover. */
function SaveToggle({
  item,
  onToggleSave,
  overlay = false,
}: {
  item: EventItem;
  onToggleSave: NonNullable<Props["onToggleSave"]>;
  overlay?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => onToggleSave(item.event.id, !item.saved)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={item.saved ? "Remove from saved events" : "Save event"}
      accessibilityState={{ selected: item.saved }}
      style={[styles.saveToggle, overlay && { backgroundColor: theme.surfaceRaised }]}
    >
      <Ionicons
        name={item.saved ? "bookmark" : "bookmark-outline"}
        size={20}
        color={item.saved ? theme.brand : theme.text}
      />
    </Pressable>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  flexShrink: { flexShrink: 1 },
  // hero
  // The card doesn't clip (on iOS that would also clip its shadow); the
  // full-bleed cover rounds its own top corners instead.
  heroCard: {
    marginHorizontal: Spacing.three,
    marginBottom: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.xl,
    ...Elevation[1],
  },
  heroCoverWrap: {
    position: "relative",
    overflow: "hidden",
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
  },
  heroCover: { width: "100%", height: 168, aspectRatio: undefined, borderRadius: 0 },
  heroBody: { paddingHorizontal: Spacing.three, paddingTop: 14, paddingBottom: Spacing.three, gap: 6 },
  heroTitle: { marginBottom: 2 },
  dateTile: {
    position: "absolute",
    top: Spacing.three,
    left: Spacing.three,
    minWidth: 52,
    alignItems: "center",
    paddingHorizontal: Spacing.two,
    paddingVertical: 6,
    borderRadius: BorderRadius.md,
  },
  saveButton: { position: "absolute", top: Spacing.three, right: Spacing.three },
  saveToggle: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  metaRow: { flexDirection: "row", alignItems: "flex-start", gap: 4 },
  metaIcon: { marginTop: 3 },
  heroFooter: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 6,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  pillDot: { width: 6, height: 6, borderRadius: 3 },
  // row
  rowCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    marginHorizontal: Spacing.three,
    marginBottom: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
  },
  rowDate: { width: 52, minHeight: 56, borderRadius: BorderRadius.md, alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1, gap: 2 },
  rowSummary: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  // shared
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  actions: { flexDirection: "row", alignItems: "center", gap: 14, paddingTop: 2 },
  meta: { fontSize: 13, lineHeight: 18 },
  counts: { fontSize: 12, lineHeight: 16 },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
  tag: { borderRadius: BorderRadius.full, paddingHorizontal: 9, paddingVertical: 3 },
  tagText: { fontSize: 11, fontWeight: "700" },
  // compact
  compactCard: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 12,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginHorizontal: Spacing.one,
    marginVertical: Spacing.two,
    padding: Spacing.two,
  },
  compactCoverWrap: { width: 116, minHeight: 104 },
  compactCover: { width: "100%", height: "100%", aspectRatio: undefined, borderRadius: BorderRadius.md },
  compactBody: { flex: 1, gap: 3 },
  compactDate: { fontSize: 12, fontWeight: "700", lineHeight: 15 },
  compactTitle: { flex: 1, fontSize: 16, fontWeight: "800", lineHeight: 21 },
});
