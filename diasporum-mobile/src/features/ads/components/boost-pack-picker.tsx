/** Packs of views from the App Store or Google Play, each with the store's own price. */
import React from "react";
import { StyleSheet, View } from "react-native";
import type { PurchasesStoreProduct } from "react-native-purchases";

import { t } from "@/core/i18n";
import { Spacing } from "@/shared/theme/spacing";
import type { BoostPack } from "../types/advertiser-types";
import { ChoiceRow } from "./choice-row";

export function BoostPackPicker({
  packs,
  products,
  selected,
  onSelect,
}: {
  packs: BoostPack[];
  products: Record<string, PurchasesStoreProduct>;
  selected: string | null;
  onSelect: (packId: string) => void;
}) {
  return (
    <View style={styles.list} accessibilityRole="radiogroup">
      {packs.map((pack) => (
        <ChoiceRow
          key={pack.id}
          icon="eye-outline"
          title={t("boost.packViews", { views: pack.views.toLocaleString() })}
          detail={t("boost.packDays", { days: pack.days })}
          price={products[pack.storeProductId]?.priceString}
          selected={pack.id === selected}
          onPress={() => onSelect(pack.id)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ list: { gap: Spacing.two } });
