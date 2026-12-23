/**
 * Read-only chips for the communities a shop markets to (public shop page).
 * The home community comes first (backend order) and carries a home icon.
 */
import React from "react";
import { Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useTheme } from "@/hooks/use-theme";
import type { ShopCommunityView } from "../types/shop-types";
import { Fonts } from "@/constants/theme";

export function ShopCommunityChips({ communities }: { communities: readonly ShopCommunityView[] }) {
  const theme = useTheme();
  if (communities.length === 0) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 }}
      accessibilityLabel={`Communities: ${communities.map((c) => c.name).join(", ")}`}>
      {communities.map((c) => (
        <View key={c.communityId} style={{
          flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999,
          paddingHorizontal: 10, paddingVertical: 4,
          backgroundColor: c.home ? theme.brandSubtle : theme.backgroundElement,
        }}>
          <Ionicons name={c.home ? "home" : "people-outline"} size={11}
            color={c.home ? theme.brand : theme.textSecondary} />
          <Text style={{ fontSize: 12, fontFamily: Fonts.semiBold, color: c.home ? theme.brand : theme.textSecondary }}>
            {c.name}
          </Text>
        </View>
      ))}
    </View>
  );
}
