/** Placeholder product grid shown while the Shop's first page loads (instead of a bare spinner). */
import React, { useEffect, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";

import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useReduceMotion } from "@/hooks/use-reduce-motion";

const ROWS = 3;

export function BrowseSkeleton({ cardWidth }: { cardWidth: number }) {
  const theme = useTheme();
  const [pulse] = useState(() => new Animated.Value(0.55));
  const reduce = useReduceMotion();

  useEffect(() => {
    if (reduce) {
      pulse.setValue(0.8);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduce]);

  const block = { backgroundColor: theme.backgroundSelected };
  return (
    <Animated.View
      accessible
      accessibilityLabel="Loading items for sale"
      accessibilityRole="progressbar"
      style={[styles.root, { opacity: pulse }]}
    >
      {Array.from({ length: ROWS }, (_, row) => (
        <View key={row} style={styles.row}>
          {[0, 1].map((col) => (
            <View key={col} style={{ width: cardWidth }}>
              <View style={[styles.image, block, { width: cardWidth, height: cardWidth }]} />
              <View style={[styles.line, block, { width: "86%" }]} />
              <View style={[styles.line, block, { width: "42%" }]} />
              <View style={[styles.line, styles.lineSmall, block, { width: "60%" }]} />
            </View>
          ))}
        </View>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.three, paddingTop: Spacing.three },
  row: { flexDirection: "row", gap: 12 },
  image: { borderRadius: 12, marginBottom: Spacing.two },
  line: { height: 12, borderRadius: BorderRadius.xs, marginTop: 6 },
  lineSmall: { height: 10 },
});
