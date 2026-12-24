/**
 * HappeningNow — Home's "Happening now" strip (concept "02 · Home"): the next
 * few upcoming events as large gradient cards in a horizontal carousel, with
 * "See all" opening the Events screen. Renders nothing when there are none.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { HighlightGradients, StaticColors, whiteAlpha } from "@/constants/colors";
import { useNow } from "@/hooks/use-now";
import { SectionHeading } from "@/shared/components/concept-kit";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { EventItem } from "@/features/events/types/event-types";
import { formatEventShort, toDateInput, toTimeInput } from "@/features/events/utils/event-time";

const DAY_MS = 24 * 60 * 60 * 1000;
/** From this hour (event-local) "Today" reads as "Tonight". */
const EVENING_HOUR = 17;

/**
 * "Tonight · 19:00", "Today · 12:30", "Tomorrow · 18:00", "On now", or
 * "Sat 14 Dec · 19:00" — in the event's own timezone.
 */
export function happeningWhen(startsAt: string, timeZone: string, now: number): string {
  const tz = timeZone || "UTC";
  const start = Date.parse(startsAt);
  if (!Number.isNaN(start) && start <= now) return "On now";
  const day = toDateInput(startsAt, tz);
  const time = toTimeInput(startsAt, tz);
  if (day && day === toDateInput(new Date(now).toISOString(), tz)) {
    return `${Number(time.slice(0, 2)) >= EVENING_HOUR ? "Tonight" : "Today"} · ${time}`;
  }
  if (day && day === toDateInput(new Date(now + DAY_MS).toISOString(), tz)) {
    return `Tomorrow · ${time}`;
  }
  return formatEventShort(startsAt, tz);
}

/** "Camden · 84 attending" — place (or Online) and the expected head count. */
export function happeningMeta(item: EventItem): string {
  const e = item.event;
  return [
    e.locationName ?? (e.eventMode === "ONLINE_EXTERNAL" ? "Online" : null),
    item.counts.attending > 0 ? `${item.counts.attending} attending` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function HappeningNow({
  items,
  onOpen,
  onSeeAll,
}: {
  items: EventItem[];
  onOpen: (eventId: string) => void;
  onSeeAll: () => void;
}) {
  const now = useNow();
  const { width } = useWindowDimensions();
  if (items.length === 0) return null;
  // One card and a peek of the next — never wider than a comfortable read.
  const cardWidth = Math.min(300, Math.round(width * 0.68));

  return (
    <View testID="happening-now">
      <SectionHeading title="Happening now" actionLabel="See all" onAction={onSeeAll} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={cardWidth + Spacing.two + Spacing.one}
        snapToAlignment="start"
        contentContainerStyle={styles.strip}
      >
        {items.map((item, index) => {
          const e = item.event;
          const when = happeningWhen(e.startsAt, e.timezone, now);
          const meta = happeningMeta(item);
          return (
            <Pressable
              key={e.id}
              onPress={() => onOpen(e.id)}
              accessibilityRole="button"
              accessibilityLabel={[e.title, when, meta].filter(Boolean).join(", ")}
              accessibilityHint="Opens the event"
              style={({ pressed }) => [styles.card, { width: cardWidth }, pressed && styles.pressed]}
            >
              <LinearGradient
                colors={HighlightGradients[index % HighlightGradients.length]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.top}>
                <View style={styles.icon}>
                  <Ionicons name="calendar-outline" size={16} color={StaticColors.white} />
                </View>
                <ThemedText style={[TextStyles.overline, styles.white, styles.flex]} numberOfLines={1}>
                  {when.toUpperCase()}
                </ThemedText>
              </View>
              <View style={styles.bottom}>
                <ThemedText style={[TextStyles.headline, styles.white]} numberOfLines={2}>
                  {e.title}
                </ThemedText>
                {meta ? (
                  <ThemedText style={[TextStyles.caption, styles.meta]} numberOfLines={1}>
                    {meta}
                  </ThemedText>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { gap: Spacing.two + Spacing.one, paddingHorizontal: Spacing.three, paddingBottom: Spacing.one },
  card: {
    minHeight: 140,
    padding: Spacing.three,
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
    justifyContent: "space-between",
    gap: Spacing.three,
  },
  pressed: { opacity: 0.88 },
  top: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  icon: {
    width: 28,
    height: 28,
    borderRadius: BorderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: whiteAlpha(0.2),
  },
  flex: { flex: 1 },
  bottom: { gap: 2 },
  white: { color: StaticColors.white },
  meta: { color: whiteAlpha(0.88) },
});
