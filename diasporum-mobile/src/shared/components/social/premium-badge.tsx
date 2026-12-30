/**
 * The small Premium mark beside a name. A diamond, never a tick: paying for a
 * plan says nothing about who someone is.
 */
import React from "react";
import { Ionicons } from "@expo/vector-icons";

import { t } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";

export function PremiumBadge({ size = 12 }: { size?: number }) {
  const theme = useTheme();
  return (
    <Ionicons
      name="diamond"
      size={size}
      color={theme.premium}
      accessibilityLabel={t("premium.badgeLabel")}
      testID="premium-badge"
    />
  );
}
