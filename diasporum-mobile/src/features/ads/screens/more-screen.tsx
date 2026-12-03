/** Ad Manager More section: account context and supported supporting surfaces. */

import React, { useCallback, useState } from "react";
import { ActivityIndicator } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { TextStyles } from "@/shared/theme/text-styles";
import { AdManagerFrame } from "../components/ad-manager-navigation";
import { EmptyCard, ListRow, Section } from "../components/ads-ui";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { PickOption } from "../types/advertiser-types";
import { friendlyAdsMessage } from "../utils/ads-errors";

export default function AdsMoreScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const { session } = useSession();
  const [accounts, setAccounts] = useState<PickOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setAccounts(await api.advertiserAccounts());
    } catch (e) {
      setError(friendlyAdsMessage(e, "We couldn't load your advertising accounts."));
    }
  }, [api]);
  useFocusEffect(useCallback(() => void load(), [load]));

  return (
    <AdManagerFrame active="more" title="More" subtitle="Accounts, billing and support">
      {error ? <ErrorState message={error} onRetry={load} /> : accounts === null ? <ActivityIndicator accessibilityLabel="Loading accounts" color={theme.primary} /> : (
        <>
          <Section title="Advertising accounts" icon="people-circle-outline">
            <ListRow icon="person-outline" title="Personal advertising" subtitle={session?.profile?.displayName ?? session?.profile?.username ?? "Signed-in user"} />
            {accounts.map((account) => (
              <ListRow key={account.id} icon="storefront-outline" title={account.label} subtitle="Business account · you have an ad-management role" />
            ))}
            {accounts.length === 0 ? <ThemedText style={TextStyles.caption} themeColor="textSecondary">Business accounts you can advertise for will appear here.</ThemedText> : null}
          </Section>
          <Section title="Manage" icon="grid-outline">
            <ListRow icon="images-outline" title="Ads" subtitle="Review creative approval across campaigns" onPress={() => router.push("/(app)/ads/creatives" as never)} chevron />
            <ListRow icon="card-outline" title="Billing" subtitle="Campaign budget ledger entries" onPress={() => router.push("/(app)/ads/billing" as never)} chevron />
            <ListRow icon="information-circle-outline" title="How advertising works" subtitle="Introduction and feature overview" onPress={() => router.push("/(app)/ads/intro" as never)} chevron />
          </Section>
          <Section title="Unavailable for now" icon="time-outline">
            <EmptyCard icon="time-outline" title="No global activity feed" message="The backend records campaign status history, but does not currently expose an advertiser-facing activity endpoint. Payment top-up and checkout are also unavailable in-app." />
          </Section>
        </>
      )}
    </AdManagerFrame>
  );
}
