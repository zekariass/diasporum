/**
 * HappeningNow — Home's "Happening now" strip (concept "02 · Home"): the next
 * few upcoming events as small gradient cards in a horizontal carousel, with
 * "See all" opening the Events screen. Renders nothing when there are none.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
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
  if (!Number.isNaN(start) && start <= now) return t("home.onNow");
  const day = toDateInput(startsAt, tz);
  const time = toTimeInput(startsAt, tz);
  if (day && day === toDateInput(new Date(now).toISOString(), tz)) {
    return t(Number(time.slice(0, 2)) >= EVENING_HOUR ? "home.tonightAt" : "home.todayAt", { time });
  }
  if (day && day === toDateInput(new Date(now + DAY_MS).toISOString(), tz)) {
    return t("home.tomorrowAt", { time });
  }
  return formatEventShort(startsAt, tz);
}

/** The place, or "Online"; null when neither is known. */
export function happeningPlace({ event: e }: EventItem): string | null {
  return e.locationName ?? (e.eventMode === "ONLINE_EXTERNAL" ? t("home.online") : null);
}

/** "Camden · 84 attending" — place (or Online) and the expected head count. */
export function happeningMeta(item: EventItem): string {
  return [
    happeningPlace(item),
    item.counts.attending > 0 ? t("home.attending", { count: item.counts.attending }) : null,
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
  const cardWidth = Math.min(240, Math.round(width * 0.62));

  return (
    <View testID="happening-now">
      <SectionHeading title={t("home.happeningNow")} actionLabel={t("common.seeAll")} onAction={onSeeAll} compact />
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
              accessibilityHint={t("home.opensEvent")}
              style={({ pressed }) => [styles.card, { width: cardWidth }, pressed && styles.pressed]}
            >
              <LinearGradient
                colors={HighlightGradients[index % HighlightGradients.length]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <ThemedText style={[TextStyles.caption, styles.when]} numberOfLines={1}>
                {[when, happeningPlace(item)].filter(Boolean).join(" · ")}
              </ThemedText>
              <ThemedText style={[TextStyles.name, styles.title]} numberOfLines={2}>
                {e.title}
              </ThemedText>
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
    minHeight: 84,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
    gap: Spacing.one,
  },
  pressed: { opacity: 0.88 },
  title: { color: StaticColors.white },
  when: { color: whiteAlpha(0.9) },
});
