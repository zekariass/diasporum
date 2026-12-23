/**
 * PremiumRequiredSheet (Figma "Create Post - Premium required"): shown when a
 * community needs Premium to post in. The price is the cheapest monthly plan
 * the member can buy; it is left out when billing has none to quote.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Elevation, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { SheetModal } from "@/shared/components/sheet-modal";

const PERKS = [
  "Post to any joined community, or several at once",
  "A monthly allowance for posting outside your home community",
  "Manage or cancel your plan any time",
];

interface Props {
  visible: boolean;
  communityName?: string | null;
  /** e.g. "£3.99" for a monthly plan. */
  monthlyPrice?: string | null;
  onStart: () => void;
  onDismiss: () => void;
}

export function PremiumRequiredSheet({ visible, communityName, monthlyPrice, onStart, onDismiss }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <SheetModal visible={visible} transparent animationType="slide" onRequestClose={onDismiss}>
      <View style={[styles.root, { backgroundColor: theme.scrim }]}>
        <Pressable style={styles.flex} onPress={onDismiss} accessibilityLabel="Close" />
        <View
          testID="premium-required-sheet"
          style={[
            styles.sheet,
            Elevation[3],
            { backgroundColor: theme.surfaceRaised, paddingBottom: Space.xxl + insets.bottom },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />
          <View style={[styles.badge, { backgroundColor: theme.premiumSubtle }]}>
            <Ionicons name="diamond-outline" size={30} color={theme.premium} />
          </View>
          <ThemedText style={[TextStyles.title, styles.center]}>
            Post in every community you join
          </ThemedText>
          <ThemedText style={[TextStyles.secondary, styles.center]} themeColor="textSecondary">
            Reading and replying is always free. Premium lets you post outside your home
            community.
          </ThemedText>
          <View style={styles.perks}>
            {PERKS.map((p) => (
              <View key={p} style={styles.perk}>
                <Ionicons name="checkmark-circle" size={18} color={theme.success} />
                <ThemedText style={[TextStyles.secondary, styles.perkText]}>{p}</ThemedText>
              </View>
            ))}
          </View>
          {monthlyPrice ? (
            <ThemedText style={TextStyles.title}>
              {monthlyPrice}
              <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                {" "}/ month
              </ThemedText>
            </ThemedText>
          ) : null}
          <Pressable
            onPress={onStart}
            accessibilityRole="button"
            accessibilityLabel="Start Premium"
            style={[styles.cta, { backgroundColor: theme.brand }]}
          >
            <ThemedText style={[TextStyles.button, { color: theme.textOnBrand }]}>
              Start Premium
            </ThemedText>
          </Pressable>
          <Pressable onPress={onDismiss} accessibilityRole="button" hitSlop={8}>
            <ThemedText style={[TextStyles.button, styles.center, { color: theme.textBrand }]}>
              {communityName ? `Post only to ${communityName}` : "Not now"}
            </ThemedText>
          </Pressable>
        </View>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  flex: { flex: 1 },
  sheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    paddingHorizontal: Space.xl,
    paddingTop: Space.sm,
    alignItems: "center",
    gap: Space.lg,
  },
  handle: { width: 36, height: 5, borderRadius: 3 },
  badge: {
    width: 56,
    height: 56,
    borderRadius: BorderRadius.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  center: { textAlign: "center" },
  perks: { alignSelf: "stretch", gap: Space.sm },
  perk: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  perkText: { flex: 1 },
  cta: {
    alignSelf: "stretch",
    alignItems: "center",
    paddingVertical: Space.lg,
    borderRadius: BorderRadius.full,
  },
});
