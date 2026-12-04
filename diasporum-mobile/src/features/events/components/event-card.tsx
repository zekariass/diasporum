/**
 * EventCard — two layouts sharing one data model:
 *  - "hero" (default; discovery / saved / my events): full-width rounded
 *    cover with the urgency badge, bold title with share + save on the
 *    right, a "date · time · place" meta line, attendance counts and status
 *    tags — the Eventbrite-style direction from screen-designs.
 *  - "compact": cover thumbnail on the left (profile Events tab).
 *
 * No price is shown: the event APIs carry no ticketing data, so a price line
 * here would be a guess (the detail screen shows real prices from the
 * ticket-types endpoint).
 */

import React from "react";
import { Pressable, Share, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { type ThemeTokens, blackAlpha, whiteAlpha } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { EventItem, RsvpStatus } from "../types/event-types";
import { countsSummary, eventDayBadge, formatEventDate } from "../utils/event-time";
import { TextStyles } from "@/shared/theme/text-styles";
import { EventCover } from "./event-cover";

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
  variant?: "hero" | "compact";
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
      message: `${e.title} — ${formatEventDate(e.startsAt, e.timezone)}\ndiasporummobile://events/${e.id}`,
    });
  } catch {
    // User dismissed the sheet — not an error.
  }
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
            name={item.saved ? "heart" : "heart-outline"}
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
  const soldOut = soldOutTag && item.soldOut && !cancelled;
  if (!item.category && !cancelled && !isDraft && !item.myRsvp && !soldOut) {
    return null;
  }
  return (
    <View style={styles.tagRow}>
      {item.category && (
        <View style={[styles.tag, { backgroundColor: theme.primarySurface }]}>
          <ThemedText style={[styles.tagText, { color: theme.primary }]}>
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
      {item.myRsvp && !cancelled && (
        <View style={[styles.tag, { backgroundColor: theme.primarySurface }]}>
          <ThemedText style={[styles.tagText, { color: theme.primary }]}>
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

/** Rotated "SOLD OUT" stamp on the cover's bottom-right corner — takes
 * precedence over the urgency badge, so a sold-out card never also says
 * "Few spots left". */
function SoldOutStamp() {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.stamp} pointerEvents="none">
      <ThemedText style={styles.stampText}>Sold out</ThemedText>
    </View>
  );
}

function CoverBadge({ item }: { item: EventItem }) {
  const theme = useTheme();
  const styles = useThemedStyles(createStyles);
  if (!item.soldOut && hasFewSpotsLeft(item)) {
    return (
      <View style={[styles.badge, styles.urgencyBadge]}>
        <Ionicons name="flame" size={12} color={theme.success} />
        <ThemedText style={styles.urgencyText}>Few spots left</ThemedText>
      </View>
    );
  }
  if (item.event.visibilityScope === "COUNTRY") {
    return (
      <View style={[styles.badge, styles.scopeBadge]}>
        <Ionicons name="globe-outline" size={11} color={theme.staticWhite} />
        <ThemedText style={styles.scopeBadgeText}>Country-wide</ThemedText>
      </View>
    );
  }
  return null;
}

export function EventCard({ item, onPress, onToggleSave, variant = "hero" }: Props) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const e = item.event;
  const when = formatEventDate(e.startsAt, e.timezone);
  const counts = countsSummary(item.counts.going, item.counts.interested, item.counts.waitlisted);
  const tile = eventDayBadge(e.startsAt, e.timezone);
  const capacity = e.capacity !== null ? ` · ${e.capacity} spots` : "";

  if (variant === "compact") {
    return (
      <Pressable
        onPress={() => onPress(e.id)}
        accessibilityRole="button"
        accessibilityLabel={`${e.title} event, ${when}`}
        style={({ pressed }) => [
          styles.compactCard,
          { borderColor: theme.border, backgroundColor: theme.background, opacity: pressed ? 0.92 : 1 },
        ]}
      >
        <View style={styles.compactCoverWrap}>
          <EventCover eventId={e.id} coverMediaId={e.coverMediaId} style={styles.compactCover} />
        </View>
        <View style={styles.compactBody}>
          <ThemedText style={[styles.compactDate, { color: theme.primary }]} numberOfLines={1}>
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

  return (
    <Pressable
      onPress={() => onPress(e.id)}
      accessibilityRole="button"
      accessibilityLabel={`${e.title} event, ${when}`}
      style={({ pressed }) => [
        styles.heroCard,
        {
          backgroundColor: theme.surface,
          borderColor: theme.borderDefault,
          opacity: pressed ? 0.94 : 1,
        },
      ]}
    >
      <View style={styles.heroCoverWrap}>
        <EventCover eventId={e.id} coverMediaId={e.coverMediaId} style={styles.heroCover} />
        <View style={[styles.dateTile, { backgroundColor: theme.surface }]} testID="event-date-tile">
          <ThemedText style={[TextStyles.badge, { color: theme.categoryEvents }]}>
            {tile.month}
          </ThemedText>
          <ThemedText style={TextStyles.headline}>{tile.day}</ThemedText>
        </View>
        <CoverBadge item={item} />
        {item.soldOut && !e.cancelledAt && <SoldOutStamp />}
      </View>
      <View style={styles.heroBody}>
        <View style={styles.titleRow}>
          <ThemedText style={styles.heroTitle} numberOfLines={2}>
            {e.title}
          </ThemedText>
          <Actions item={item} onToggleSave={onToggleSave} size={22} />
        </View>
        <ThemedText style={styles.heroMeta} themeColor="textSecondary" numberOfLines={1}>
          {when} · {placeLabel(e)}
        </ThemedText>
        <ThemedText style={styles.heroCounts} numberOfLines={1}>
          {counts}
          {capacity}
        </ThemedText>
        <Tags item={item} />
      </View>
    </Pressable>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  // hero
  heroCard: {
    marginHorizontal: Spacing.three,
    marginTop: Spacing.three,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
  },
  heroCoverWrap: { position: "relative" },
  heroCover: { width: "100%", aspectRatio: 2 / 1, borderRadius: 0 },
  heroBody: { padding: Spacing.three, gap: 6 },
  dateTile: {
    position: "absolute",
    top: Spacing.three,
    left: Spacing.three,
    minWidth: 44,
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
  },
  heroTitle: { flex: 1, ...TextStyles.headline },
  heroMeta: { ...TextStyles.secondary },
  heroCounts: { ...TextStyles.labelSmall },
  badge: {
    position: "absolute",
    top: Spacing.two,
    right: Spacing.two,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  urgencyBadge: { backgroundColor: theme.successSubtle },
  urgencyText: {
    color: theme.success,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  scopeBadge: { backgroundColor: blackAlpha(0.72) },
  scopeBadgeText: { color: theme.staticWhite, fontSize: 11, fontWeight: "700" },
  stamp: {
    position: "absolute",
    bottom: Spacing.two,
    right: Spacing.two,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignItems: "center",
    borderWidth: 2.5,
    borderColor: theme.danger,
    borderRadius: BorderRadius.sm,
    backgroundColor: whiteAlpha(0.88),
    transform: [{ rotate: "-12deg" }],
  },
  stampText: {
    color: theme.danger,
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 2,
    textTransform: "uppercase",
  },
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
