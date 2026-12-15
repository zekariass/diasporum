/**
 * Market helpers for the Shop: the country label used in pickers, and the state shown when no market
 * could be loaded at all. The picker itself is the Country card in shop-location-bar.
 */
import React from "react";
import { ActivityIndicator, View } from "react-native";

import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useTheme } from "@/hooks/use-theme";
import { ShopEmpty } from "./shop-ui";
import type { Market } from "../types/shop-types";

export function marketLabel(market: Pick<Market, "countryName" | "flagEmoji">): string {
  return `${market.flagEmoji ? `${market.flagEmoji} ` : ""}${market.countryName}`;
}

/** What the Shop shows while there is no market: a spinner, the load error, or "nothing open yet". */
export function MarketGate({
  loading,
  error,
  onRetry,
}: {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const theme = useTheme();
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={theme.primary} />
      </View>
    );
  }
  if (error) return <ErrorState message="We couldn't load the shop's countries. Check your connection and try again." onRetry={onRetry} />;
  return (
    <ShopEmpty
      icon="earth-outline"
      title="The shop isn't open in your country yet"
      message="No marketplace countries are available right now. Check back soon."
      action={<PrimaryButton label="Check again" variant="secondary" onPress={onRetry} />}
    />
  );
}

