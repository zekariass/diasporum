/** What a plan includes, one line each. */
import React from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { BenefitLine } from "../utils/plan-benefits";

export function BenefitList({ lines }: { lines: readonly BenefitLine[] }) {
  const theme = useTheme();
  return (
    <View style={styles.list}>
      {lines.map((line) => (
        <View key={line.key} style={styles.row} accessible accessibilityLabel={`${line.title}. ${line.detail}`}>
          <View style={[styles.tile, { backgroundColor: theme.premiumSubtle }]}>
            <Ionicons name={line.icon} size={18} color={theme.premium} />
          </View>
          <View style={styles.copy}>
            <ThemedText style={TextStyles.name}>{line.title}</ThemedText>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">{line.detail}</ThemedText>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Space.md },
  row: { flexDirection: "row", gap: Space.md },
  tile: { width: 36, height: 36, borderRadius: BorderRadius.md, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, gap: 2 },
});
