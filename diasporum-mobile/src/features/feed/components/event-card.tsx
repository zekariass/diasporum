/**
 * EventCard — feed-native rendering of EVENT_REFERENCE items (v10.17).
 *
 * The outer frame mirrors PostItem exactly — same avatar column, padding,
 * typography and divider — so an event reads as a natural timeline item: an
 * organizer header, the Events badge and a Figma "Reference Card" (date tile,
 * title, when and where, live RSVP counts) that taps through to Event Detail.
 * Feed interactions (reactions/comments) are post-only, so the event item
 * deliberately renders no action row rather than pretending.
 */

import React from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";

import { CategoryBadge } from "@/shared/components/social/category-badge";
import { IdentityLine } from "@/shared/components/social/identity-line";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { timeAgo } from "../utils/time-ago";
import { Avatar } from "./avatar";
import type { EventSummary } from "../types/feed-types";
import { useNow } from "@/hooks/use-now";

function isOnline(mode: string): boolean {
  return mode === "ONLINE_VOICE" || mode === "ONLINE_EXTERNAL";
}

function tz(timezone: string): string | undefined {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return timezone;
  } catch {
    return undefined;
  }
}

function formatTime(instant: string, timezone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: tz(timezone),
  }).format(new Date(instant));
}

/**
 * "Saturday, 20 February · 5:00 PM – 9:00 PM" in the event's own
 * timezone. End time only appears when the event has one; if the end lands
 * on another day the range shows the end date as well.
 */
export function formatEventWhen(
  startsAt: string,
  endsAt: string | null,
  timezone: string,
): string {
  const start = new Date(startsAt);
  const zone = tz(timezone);
  const dateFmt = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: zone,
  });
  const date = dateFmt.format(start);
  const startTime = formatTime(startsAt, timezone);
  if (!endsAt) return `${date} · ${startTime}`;
  const end = new Date(endsAt);
  if (end.getTime() <= start.getTime()) return `${date} · ${startTime}`;
  const sameDay = dateFmt.format(start) === dateFmt.format(end);
  const endTime = formatTime(endsAt, timezone);
  if (sameDay) return `${date} · ${startTime} – ${endTime}`;
  return `${date} · ${startTime} – ${dateFmt.format(end)}, ${endTime}`;
}

/** Date tile parts ("FEB", "20") in the event's own timezone. */
function dateTile(startsAt: string, timezone: string): { month: string; day: string } {
  const start = new Date(startsAt);
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(undefined, { ...options, timeZone: tz(timezone) }).format(start);
  return { month: part({ month: "short" }).toLocaleUpperCase(), day: part({ day: "numeric" }) };
}

/** "Fri 5:00 PM" in the event's own timezone. */
function shortWhen(startsAt: string, timezone: string): string {
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: tz(timezone) })
    .format(new Date(startsAt));
  return `${weekday} ${formatTime(startsAt, timezone)}`;
}

function participationLabel(event: EventSummary): string | null {
  const parts: string[] = [];
  const attending = event.attendingCount ?? event.rsvpCount;
  if (attending > 0) {
    parts.push(`${attending} attending`);
  }
  if ((event.interestedCount ?? 0) > 0) {
    parts.push(`${event.interestedCount} interested`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export const EventCard = React.memo(function EventCard({
  eventSummary,
  publishedAt,
  onPress,
  style,
}: {
  eventSummary: EventSummary;
  publishedAt: string;
  onPress: () => void;
  /** Extra container style (Home lays the row out as a card). */
  style?: StyleProp<ViewStyle>;
}) {
  const now = useNow();
  const theme = useTheme();
  const online = isOnline(eventSummary.eventMode);
  const participation = participationLabel(eventSummary);
  const organizerName = eventSummary.organizerDisplayName ?? "Organizer";
  const date = dateTile(eventSummary.startsAt, eventSummary.timezone);
  const place = online ? "Online event" : (eventSummary.locationName ?? "Location to be announced");

  return (
    <View style={[styles.row, { borderBottomColor: theme.border }, style]} testID="event-feed-card">
      {/* Avatar column — identical geometry to PostItem. */}
      <View style={styles.avatarCol}>
        <Avatar
          name={organizerName}
          mediaId={eventSummary.organizerAvatarMediaId}
          userId={eventSummary.organizerId ?? undefined}
          size={40}
        />
      </View>

      <View style={styles.body}>
        <IdentityLine displayName={organizerName} time={timeAgo(publishedAt, now)} />

        <View style={styles.badgeRow}>
          <CategoryBadge name="Events" />
          {eventSummary.cancelled ? (
            <View style={[styles.state, { backgroundColor: theme.errorSurface }]}>
              <ThemedText style={[TextStyles.badge, { color: theme.danger }]}>Cancelled</ThemedText>
            </View>
          ) : eventSummary.soldOut ? (
            <View style={[styles.state, { backgroundColor: theme.backgroundElement }]}>
              <ThemedText style={TextStyles.badge} themeColor="textSecondary">Sold out</ThemedText>
            </View>
          ) : null}
        </View>

        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`View event: ${eventSummary.title}`}
          style={({ pressed }) => [styles.reference, { borderColor: theme.border }, pressed && styles.pressed]}
        >
          <View style={[styles.date, { backgroundColor: theme.categoryEventsSubtle }]}>
            <ThemedText style={[TextStyles.badge, { color: theme.categoryEvents }]}>{date.month}</ThemedText>
            <ThemedText style={[TextStyles.title, { color: theme.categoryEvents }]}>{date.day}</ThemedText>
          </View>
          <View style={styles.referenceCopy}>
            <ThemedText style={TextStyles.name} numberOfLines={2}>
              {eventSummary.title}
            </ThemedText>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
              {`${shortWhen(eventSummary.startsAt, eventSummary.timezone)} · ${place}`}
            </ThemedText>
            {participation ? (
              <ThemedText style={TextStyles.labelSmall} numberOfLines={1}>
                {participation}
              </ThemedText>
            ) : null}
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  // Outer geometry matches PostItem's row exactly.
  row: {
    flexDirection: "row",
    gap: Space.md,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatarCol: { width: 40, flexShrink: 0, paddingTop: 1, alignItems: "center" },
  body: { flex: 1, minWidth: 0, gap: Space.sm },
  badgeRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  state: { paddingHorizontal: Space.sm, paddingVertical: 2, borderRadius: BorderRadius.full },
  reference: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    padding: Space.md,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
  },
  date: {
    width: 48,
    minHeight: 52,
    borderRadius: BorderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  referenceCopy: { flex: 1, minWidth: 0, gap: 2 },
  pressed: { opacity: 0.7 },
});
