/**
 * Minimal feature route-group layout: a header-less Stack wrapped in the
 * feature's right-drawer scope, so the feature's drawer covers every screen
 * of the feature (sub-screens included) and is cleared when the user leaves.
 */

import React from "react";
import { Stack } from "expo-router";

import { FeatureRightDrawerScope } from "./feature-right-drawer";

export function FeatureStackLayout({ fallback = null }: { fallback?: React.ReactNode }) {
  return (
    <FeatureRightDrawerScope fallback={fallback}>
      <Stack screenOptions={{ headerShown: false }} />
    </FeatureRightDrawerScope>
  );
}
