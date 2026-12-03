import { Stack } from "expo-router";

import { AdsAccountProvider } from "@/features/ads/hooks/ads-account-context";

export default function AdsLayout() {
  return (
    <AdsAccountProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </AdsAccountProvider>
  );
}
