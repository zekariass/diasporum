/**
 * Buyer-case building blocks shared by the buyer ("My cases", case detail) and
 * seller (shop cases) screens.
 */
import React from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { formatMoney, StatusPill } from "./shop-ui";
import {
  caseReasonLabel,
  caseResolutionLabel,
  caseTimestamp,
  isCaseResponseOverdue,
} from "../utils/cases";
import type { BuyerCaseView } from "../types/shop-types";

/** Compact list row: shop/order, reason, status and the headline outcome. */
export function CaseSummaryCard({
  item,
  perspective,
  onPress,
}: {
  item: BuyerCaseView;
  perspective: "buyer" | "seller";
  onPress?: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed }) => ({ gap: 6, opacity: pressed ? 0.8 : 1 })}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }} numberOfLines={1}>
          {perspective === "buyer" ? `${item.shopName} · ` : ""}{item.sellerOrderNumber}
        </ThemedText>
        <StatusPill status={item.status} />
      </View>
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        {caseReasonLabel(item.reasonCode)} · opened {item.createdAt.slice(0, 10)}
      </ThemedText>
      <CaseOutcomeLine item={item} perspective={perspective} />
    </Pressable>
  );
}

/** One line describing where the case stands, worded for the viewer. */
export function CaseOutcomeLine({ item, perspective }: {
  item: BuyerCaseView;
  perspective: "buyer" | "seller";
}) {
  const theme = useTheme();
  if (item.status === "CLOSED") {
    const refunded = item.resolution === "REFUNDED" && item.refunded;
    return (
      <ThemedText type="small" style={{ color: refunded ? theme.success : theme.textSecondary }}>
        {caseResolutionLabel(item.resolution) || "Closed"}
        {refunded ? ` · ${formatMoney(item.refunded)}` : ""}
      </ThemedText>
    );
  }
  if (item.status === "NEEDS_RESPONSE") {
    const overdue = isCaseResponseOverdue(item);
    const due = caseTimestamp(item.sellerResponseDueAt);
    const text = perspective === "seller"
      ? (overdue ? `Response overdue (was due ${due})` : `Respond by ${due}`)
      : (overdue ? "Seller didn't respond in time — going to review" : `Waiting for the seller until ${due}`);
    return (
      <ThemedText type="small" style={{ color: overdue ? theme.error : theme.warning }}>{text}</ThemedText>
    );
  }
  return (
    <ThemedText type="small" style={{ color: theme.textSecondary }}>
      Being reviewed by the marketplace team
    </ThemedText>
  );
}

/** Full case contents: statement, seller response, outcome and amounts. */
export function CaseDetailBody({ item, perspective }: {
  item: BuyerCaseView;
  perspective: "buyer" | "seller";
}) {
  const theme = useTheme();
  const quote = { borderLeftWidth: 3, paddingLeft: 10, gap: 2 } as const;
  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 4 }}>
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          {caseReasonLabel(item.reasonCode)} · opened {caseTimestamp(item.createdAt)}
        </ThemedText>
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          Order total in question: {formatMoney(item.disputedAmount)}
        </ThemedText>
        <CaseOutcomeLine item={item} perspective={perspective} />
      </View>

      {item.buyerStatement ? (
        <View style={[quote, { borderLeftColor: theme.border }]}>
          <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
            {perspective === "buyer" ? "Your statement" : "Buyer's statement"}
          </ThemedText>
          <ThemedText style={{ color: theme.text }}>{item.buyerStatement}</ThemedText>
        </View>
      ) : null}

      {item.sellerResponse ? (
        <View style={[quote, { borderLeftColor: theme.primary }]}>
          <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
            {perspective === "seller" ? "Your response" : "Seller's response"}
            {item.sellerRespondedAt ? ` · ${caseTimestamp(item.sellerRespondedAt)}` : ""}
          </ThemedText>
          <ThemedText style={{ color: theme.text }}>{item.sellerResponse}</ThemedText>
        </View>
      ) : null}

      {item.status === "CLOSED" ? (
        <View style={{ backgroundColor: item.resolution === "REFUNDED" ? theme.successSurface
          : theme.backgroundSelected, borderRadius: 12, padding: 12, gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Ionicons name={item.resolution === "REFUNDED" ? "checkmark-circle-outline" : "close-circle-outline"}
              size={16} color={item.resolution === "REFUNDED" ? theme.success : theme.textSecondary} />
            <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }}>
              {caseResolutionLabel(item.resolution) || "Closed"}
            </ThemedText>
            {item.resolvedAt ? (
              <ThemedText type="small" style={{ color: theme.textMuted }}>{item.resolvedAt.slice(0, 10)}</ThemedText>
            ) : null}
          </View>
          {item.refunded ? (
            <ThemedText type="small" style={{ color: theme.text }}>
              Refunded {formatMoney(item.refunded)}
            </ThemedText>
          ) : null}
          {item.resolutionNote ? (
            <ThemedText type="small" style={{ color: theme.textSecondary }}>{item.resolutionNote}</ThemedText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
