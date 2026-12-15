/**
 * Market chooser for the Shop: a chip showing where the buyer is shopping (country + currency) that
 * opens a sheet of the open markets, and the state shown when no market could be loaded at all.
 */
import React, { useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { OptionSheet } from "@/shared/components/option-sheet";
import { ChoiceChip } from "@/shared/components/social/choice-chip";
import { useTheme } from "@/hooks/use-theme";
import { ShopEmpty } from "./shop-ui";
import type { Market } from "../types/shop-types";

export function marketLabel(market: Pick<Market, "countryName" | "flagEmoji">): string {
  return `${market.flagEmoji ? `${market.flagEmoji} ` : ""}${market.countryName}`;
}

export function MarketChip({
  market,
  markets,
  onSelect,
}: {
  market: Market;
  markets: readonly Market[];
  onSelect: (countryId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const options = useMemo(
    () => markets.map((m) => ({
      id: m.countryId,
      label: marketLabel(m),
      sublabel: [m.defaultCurrency, m.marketStatus === "BROWSING_ONLY" ? "Browsing only" : null]
        .filter(Boolean).join(" · "),
    })),
    [markets],
  );
  return (
    <>
      <ChoiceChip
        label={[market.flagEmoji, market.iso2, market.defaultCurrency].filter(Boolean).join(" ")}
        selected={false}
        icon="location-outline"
        trailingIcon="chevron-down"
        accessibilityLabel={`Shopping in ${market.countryName}. Change country`}
        onPress={() => setOpen(true)}
      />
      <OptionSheet
        visible={open}
        title="Shop in"
        options={options}
        value={market.countryId}
        searchable={options.length > 12}
        onSelect={(id) => { if (id) onSelect(id); setOpen(false); }}
        onClose={() => setOpen(false)}
      />
    </>
  );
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

