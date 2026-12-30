import React from "react";

import { t } from "@/core/i18n";
import { PrimaryButton } from "@/shared/components/primary-button";
import {
  useRestorePurchases,
  type UseRestorePurchasesOptions,
} from "../hooks/use-restore-purchases";

/**
 * "Restore purchases" for App Store / Google Play subscriptions. Renders
 * nothing where store purchases don't apply (web, no RevenueCat, or a
 * country without store plans).
 */
export function RestorePurchasesButton(props: UseRestorePurchasesOptions) {
  const { available, restoring, restore } = useRestorePurchases(props);
  if (!available) return null;
  return (
    <PrimaryButton
      label={t("restorePurchases.action")}
      variant="ghost"
      onPress={() => void restore()}
      loading={restoring}
      accessibilityHint={t("restorePurchases.hint")}
    />
  );
}
