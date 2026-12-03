/**
 * EventCard — feed-native rendering of EVENT_REFERENCE items (v10.17).
 *
 * The outer frame mirrors PostItem exactly — same avatar column, padding,
 * typography and divider — so an event reads as a natural timeline item:
 * an organizer header plus a compact rounded preview card inside it. The
 * preview carries the real event data (cover, title, timezone-aware date,
 * location, live RSVP counts); everything taps through to Event Detail.
 * Feed interactions (reactions/comments) are post-only, so the event item
 * deliberately renders no action row rather than pretending.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { EventCover } from "@/features/events/components/event-cover";
import { timeAgo } from "../utils/time-ago";
import { Avatar } from "./avatar";
import type { EventSummary } from "../types/feed-types";

/** Cover aspect — the spec asks for approximately 16:9. */
const COVER_RATIO = 16 / 9;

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

function participationLabel(event: EventSummary): string | null {
  const parts: string[] = [];
  if (event.rsvpCount > 0) {
    parts.push(`${event.rsvpCount} going`);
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
}: {
  eventSummary: EventSummary;
  publishedAt: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const online = isOnline(eventSummary.eventMode);
  const participation = participationLabel(eventSummary);
  const organizerName = eventSummary.organizerDisplayName ?? "Organizer";

  return (
    <View
      style={[styles.row, { borderBottomColor: theme.border }]}
      testID="event-feed-card"
    >
      {/* Avatar column — identical geometry to PostItem. */}
      <View style={styles.avatarCol}>
        <Avatar
          name={organizerName}
          mediaId={eventSummary.organizerAvatarMediaId}
          userId={eventSummary.organizerId ?? undefined}
          size={46}
        />
      </View>

      {/* Content column */}
      <View style={styles.body}>
        {/* Header: organizer name + time */}
        <View style={styles.header}>
          {eventSummary.organizerBusiness ? (
            <Ionicons
              name="briefcase-outline"
              size={14}
              color={theme.textSecondary}
              style={styles.headerIcon}
            />
          ) : null}
          <ThemedText style={styles.name} numberOfLines={1}>
            {organizerName}
          </ThemedText>
          <ThemedText style={styles.time} themeColor="textSecondary">
            {timeAgo(publishedAt)}
          </ThemedText>
        </View>

        {/* EVENT indicator — subtle primary-purple badge, optionally with
            the event category (Events taxonomy, not a feed category). */}
        <View style={styles.badgeRow}>
          <View
            style={[styles.badge, { backgroundColor: theme.primarySurface }]}
          >
            <Ionicons
              name="calendar-outline"
              size={12}
              color={BrandColors.primary}
            />
            <ThemedText
              style={[styles.badgeText, { color: BrandColors.primary }]}
            >
              Event
              {eventSummary.categoryDisplayName
                ? ` · ${eventSummary.categoryDisplayName}`
                : ""}
            </ThemedText>
          </View>
          {eventSummary.cancelled ? (
            <View
              style={[styles.badge, { backgroundColor: theme.errorSurface }]}
            >
              <ThemedText
                style={[styles.badgeText, { color: BrandColors.error }]}
              >
                Cancelled
              </ThemedText>
            </View>
          ) : eventSummary.soldOut ? (
            <View
              style={[
                styles.badge,
                { backgroundColor: theme.backgroundElement },
              ]}
            >
              <ThemedText
                style={[styles.badgeText, { color: theme.textSecondary }]}
              >
                Sold out
              </ThemedText>
            </View>
          ) : null}
        </View>

        {/* Event preview card — everything taps through to Event Detail. */}
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`View event: ${eventSummary.title}`}
          style={({ pressed }) => [
            styles.preview,
            { borderColor: theme.border, backgroundColor: theme.surface },
            pressed && styles.pressed,
          ]}
        >
          {/* Event covers are authorized through the events module's own
              visibility-checked endpoint — the feed media endpoint only
              covers post attachments. EventCover handles the loading,
              failure and no-cover placeholder states itself. */}
          <EventCover
            eventId={eventSummary.eventId}
            coverMediaId={eventSummary.coverMediaId}
            style={styles.cover}
          />

          <View style={styles.previewBody}>
            <ThemedText style={styles.title} numberOfLines={2}>
              {eventSummary.title}
            </ThemedText>

            <View style={styles.metaRow}>
              <Ionicons
                name="calendar-outline"
                size={14}
                color={theme.textSecondary}
              />
              <ThemedText
                style={[styles.meta, { color: theme.textSecondary }]}
              >
                {formatEventWhen(
                  eventSummary.startsAt,
                  eventSummary.endsAt,
                  eventSummary.timezone,
                )}
              </ThemedText>
            </View>

            <View style={styles.metaRow}>
              <Ionicons
                name={online ? "desktop-outline" : "location-outline"}
                size={14}
                color={theme.textSecondary}
              />
              <ThemedText
                style={[styles.meta, { color: theme.textSecondary }]}
                numberOfLines={1}
              >
                {online
                  ? "Online event"
                  : (eventSummary.locationName ?? "Location to be announced")}
              </ThemedText>
            </View>

            {participation ? (
              <ThemedText
                style={[styles.participation, { color: theme.textSecondary }]}
                numberOfLines={1}
              >
                {participation}
              </ThemedText>
            ) : null}

            <View style={[styles.ctaRow, { borderTopColor: theme.border }]}>
              <ThemedText style={[styles.cta, { color: BrandColors.primary }]}>
                View Event
              </ThemedText>
              <Ionicons
                name="chevron-forward"
                size={14}
                color={BrandColors.primary}
              />
            </View>
          </View>
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  // Outer geometry matches PostItem's row exactly.
  row: {
    flexDirection: "row",
    gap: 12,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: Spacing.two,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth * 1.5,
  },
  avatarCol: { width: 46, flexShrink: 0, paddingTop: 1, alignItems: "center" },
  body: { flex: 1, minWidth: 0, gap: 4 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 24,
  },
  headerIcon: { marginRight: -3 },
  name: { fontSize: 15, fontWeight: "700", lineHeight: 21, flexShrink: 1 },
  time: { fontSize: 13, fontWeight: "400", lineHeight: 20 },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
    flexWrap: "wrap",
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.2,
    lineHeight: 14,
  },
  pressed: { opacity: 0.85 },
  preview: {
    marginTop: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    overflow: "hidden",
  },
  // The preview card clips to its own rounded corners, so the cover itself
  // stays square-edged.
  cover: { width: "100%", aspectRatio: COVER_RATIO, borderRadius: 0 },
  previewBody: { padding: Spacing.two, gap: 7 },
  title: { fontSize: 16, fontWeight: "700", lineHeight: 21 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  meta: { fontSize: 13, lineHeight: 18, flexShrink: 1 },
  participation: { fontSize: 13, lineHeight: 18, fontWeight: "500" },
  ctaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 2,
    paddingTop: 8,
    marginTop: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cta: { fontSize: 14, fontWeight: "700" },
});
