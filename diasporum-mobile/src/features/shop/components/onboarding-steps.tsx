/**
 * Seller onboarding helpers: the backend's step list (SellerOnboarding.steps)
 * and the legal-country / market picker built from onboardingMarkets.
 */
import React from "react";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { OptionPicker } from "@/shared/components/option-picker";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { Market, OnboardingStep } from "../types/shop-types";

export function OnboardingSteps({ steps }: { steps: OnboardingStep[] }) {
  const theme = useTheme();
  if (steps.length === 0) return null;
  return (
    <View style={{ backgroundColor: theme.surface, borderRadius: BorderRadius.lg, padding: Spacing.three, gap: 12 }}>
      <ThemedText style={TextStyles.headline} accessibilityRole="header">Seller setup</ThemedText>
      {steps.map((step) => {
        const done = step.status === "DONE";
        const action = step.status === "ACTION_REQUIRED";
        const blocked = step.status === "BLOCKED";
        const icon = done ? "checkmark-circle" : action ? "alert-circle" : blocked ? "lock-closed-outline"
          : "ellipse-outline";
        const color = done ? theme.success : action ? theme.warning : theme.textMuted;
        return (
          <View key={step.key} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
            <Ionicons name={icon} size={18} color={color} style={{ marginTop: 1 }} />
            <View style={{ flex: 1 }}>
              <ThemedText style={{ color: blocked ? theme.textMuted : theme.text }}>{step.label}</ThemedText>
              {step.detail ? (
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  {/^[A-Z_]+$/.test(step.detail)
                    ? step.detail.replaceAll("_", " ").toLowerCase() : step.detail}
                </ThemedText>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** Default market: the profile country when sellers can onboard there, else the first one. */
export function defaultOnboardingMarket(markets: Market[], profileCountryId?: string | null): string | null {
  return markets.find((m) => m.countryId === profileCountryId)?.countryId ?? markets[0]?.countryId ?? null;
}

export function MarketPicker({
  markets,
  selectedId,
  onSelect,
  label = "Selling from",
}: {
  markets: Market[];
  selectedId: string | null;
  onSelect: (countryId: string) => void;
  label?: string;
}) {
  const theme = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <ThemedText type="smallBold" style={{ color: theme.text }}>{label}</ThemedText>
      <OptionPicker
        options={markets.map((m) => ({
          id: m.countryId,
          label: `${m.flagEmoji ? `${m.flagEmoji} ` : ""}${m.countryName}`,
        }))}
        selectedId={selectedId}
        onSelect={onSelect}
        placeholder="Choose your country"
        searchable={markets.length > 8}
        icon="globe-outline"
      />
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        Your legal country as a seller and the market your shop sells in.
      </ThemedText>
    </View>
  );
}
