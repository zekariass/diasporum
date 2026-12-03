/**
 * BackHomeStrip — a quiet one-liner under the feed header that anchors the
 * app's diaspora identity: origin flag + country name + home local time.
 * Non-interactive; refreshes itself once a second. Renders nothing without
 * an origin country.
 */

import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { useHomeCountry } from "../hooks/use-home-country";
import { homeLocalTime } from "../utils/home-country";

/** Re-render cadence — the clock ticks once a second so the home time
 *  visibly counts rather than sitting frozen between minute flips. */
const TICK_MS = 1_000;

export function BackHomeStrip() {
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

  const time = homeLocalTime(country.iso2, now, { withSeconds: true });
  if (time == null) return null;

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
  row: {
    alignItems: "center",
    paddingBottom: Spacing.one,
  },
  text: {
    fontSize: 12,
    lineHeight: 16,
  },
});
