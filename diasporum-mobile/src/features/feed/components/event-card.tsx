/**
 * EventCard — an event in the Home timeline (EVENT_REFERENCE items): one flat
 * row on the posts' grid, with the date where a post has its avatar, then the
 * title, when and where, who is coming and an "Interested" button. The text
 * opens the event, where going, waitlists and tickets are handled.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import type { RsvpStatus } from "@/features/events/types/event-types";
import { useTheme } from "@/hooks/use-theme";

import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { haptic } from "@/shared/utils/haptics";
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
  myRsvp = null,
  onPress,
  onToggleInterested,
}: {
  eventSummary: EventSummary;
  myRsvp?: RsvpStatus | null;
  onPress: () => void;
  onToggleInterested: () => void;
}) {
  const now = useNow();
  const theme = useTheme();
  const { title, startsAt, timezone, cancelled, soldOut } = eventSummary;
  const participation = participationLabel(eventSummary);
  const date = dateTile(startsAt, timezone);
  const place = isOnline(eventSummary.eventMode)
    ? "Online event"
    : (eventSummary.locationName ?? "Location to be announced");
  const when = `${shortWhen(startsAt, timezone)} · ${place}`;
  const state = cancelled ? "Cancelled" : soldOut ? "Sold out" : null;
  const organizer = eventSummary.organizerDisplayName;
  // Responses close when the event starts.
  const open = !cancelled && Date.parse(startsAt) > now;

  return (
    // Tapping anywhere on the row opens the event; screen readers get the text
    // and the button as two separate elements.
    <Pressable
      accessible={false}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.borderSubtle },
        pressed && styles.pressed,
      ]}
      testID="event-feed-card"
    >
      <View style={[styles.date, { backgroundColor: theme.categoryEventsSubtle }]} aria-hidden>
        <ThemedText style={[TextStyles.badge, { color: theme.categoryEvents }]}>{date.month}</ThemedText>
        <ThemedText style={[styles.day, { color: theme.categoryEvents }]}>{date.day}</ThemedText>
      </View>

      <View style={styles.body}>
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={[
            `View event: ${title}`,
            `${date.day} ${date.month}`,
            when,
            organizer ? `by ${organizer}` : null,
          ]
            .filter(Boolean)
            .join(", ")}
        >
          <ThemedText style={TextStyles.name} numberOfLines={2}>
            {title}
          </ThemedText>
          <ThemedText style={[TextStyles.caption, styles.when]} themeColor="textSecondary" numberOfLines={1}>
            {when}
          </ThemedText>
        </Pressable>

        {state || participation || open ? (
          <View style={styles.footer}>
            <View style={styles.status}>
              {state ? (
                <View
                  style={[
                    styles.state,
                    { backgroundColor: cancelled ? theme.errorSurface : theme.backgroundElement },
                  ]}
                >
                  <ThemedText
                    style={[TextStyles.badge, { color: cancelled ? theme.danger : theme.textSecondary }]}
                  >
                    {state}
                  </ThemedText>
                </View>
              ) : null}
              {participation ? (
                <ThemedText
                  style={[TextStyles.caption, styles.participation]}
                  themeColor="textSecondary"
                  numberOfLines={1}
                >
                  {participation}
                </ThemedText>
              ) : null}
            </View>
            {open ? (
              <ResponseButton
                title={title}
                myRsvp={myRsvp}
                onOpen={onPress}
                onToggleInterested={onToggleInterested}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
});

/**
 * Toggles "Interested". Someone already going or waitlisted sees that instead,
 * and the button opens the event: a stray tap must never give up their place.
 */
function ResponseButton({
  title,
  myRsvp,
  onOpen,
  onToggleInterested,
}: {
  title: string;
  myRsvp: RsvpStatus | null;
  onOpen: () => void;
  onToggleInterested: () => void;
}) {
  const theme = useTheme();
  const held = myRsvp === "GOING" || myRsvp === "WAITLISTED";
  const selected = held || myRsvp === "INTERESTED";
  const label =
    myRsvp === "GOING"
      ? t("feed.going")
      : myRsvp === "WAITLISTED"
        ? t("feed.waitlisted")
        : t("feed.interested");
  const color = selected ? theme.categoryEvents : theme.textPrimary;
  return (
    <Pressable
      onPress={() => {
        if (held) return onOpen();
        haptic.selection();
        onToggleInterested();
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={held ? `${label}: ${title}` : t("feed.interestedIn", { title })}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.response,
        {
          backgroundColor: selected ? theme.categoryEventsSubtle : theme.surfaceRaised,
          borderColor: selected ? theme.categoryEvents : theme.borderDefault,
        },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={held ? "checkmark" : selected ? "star" : "star-outline"} size={16} color={color} />
      <ThemedText style={[TextStyles.labelSmall, { color }]}>{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Outer geometry matches PostItem's thread row.
  row: {
    flexDirection: "row",
    gap: Space.md,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: Space.lg,
    paddingTop: Space.lg,
    paddingBottom: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  date: {
    width: 40,
    height: 46,
    flexShrink: 0,
    borderRadius: BorderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  day: { ...TextStyles.title, fontSize: 20, lineHeight: 24 },
  body: { flex: 1, minWidth: 0 },
  when: { marginTop: 2 },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Space.md,
    marginTop: Space.sm,
  },
  status: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: Space.sm },
  participation: { flexShrink: 1 },
  state: { paddingHorizontal: Space.sm, paddingVertical: 2, borderRadius: BorderRadius.full },
  response: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingLeft: 11,
    paddingRight: 14,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  pressed: { opacity: 0.7 },
});
