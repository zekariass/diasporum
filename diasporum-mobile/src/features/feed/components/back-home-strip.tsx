/**
 * BackHomeStrip — anchors the app's diaspora identity: origin flag + country
 * name + home local time. Non-interactive; refreshes itself once a second.
 * Renders nothing without an origin country.
 *
 * `compact` is the feed header's chip: flag + hours:minutes, no country
 * name and no seconds, so the header stays calm.
 */

import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Space, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useHomeCountry } from "../hooks/use-home-country";
import { homeLocalTime } from "../utils/home-country";

/** Re-render cadence — the clock ticks once a second so the home time
 *  visibly counts rather than sitting frozen between minute flips. */
const TICK_MS = 1_000;

export function BackHomeStrip({ compact = false }: { compact?: boolean } = {}) {
  const theme = useTheme();
  const country = useHomeCountry();
  // `now` lives in state and the interval swaps it every second — never call
  // `new Date()` in render: the React Compiler can memoize impure render-time
  // calls and freeze the clock at mount.
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), TICK_MS);
    return () => clearInterval(id);
  }, []);

  if (!country) return null;

  const time = homeLocalTime(country.iso2, now, { withSeconds: !compact });
  if (time == null) return null;

  if (compact) {
    return (
      <View
        style={[styles.chip, { backgroundColor: theme.surface }]}
        accessible
        accessibilityLabel={`Time in ${country.name}: ${time}`}
      >
        <ThemedText style={[TextStyles.count, { color: theme.textSecondary }]} numberOfLines={1}>
          {`${country.flagEmoji ?? country.iso2} ${time}`}
        </ThemedText>
      </View>
    );
  }

  const text = `${country.flagEmoji ?? ""} ${country.name} · ${time}`;

  return (
    <View style={styles.row} accessibilityLabel={`Back home: ${text}`}>
      <ThemedText
        style={[styles.text, { color: theme.textSecondary }]}
        numberOfLines={1}
      >
        {text}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 28,
    justifyContent: "center",
    paddingHorizontal: Space.sm,
    borderRadius: BorderRadius.full,
  },
  row: {
    alignItems: "center",
    paddingBottom: Spacing.one,
  },
  text: {
    fontSize: 12,
    lineHeight: 16,
  },
});
