import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { formatMoney, StatusPill } from "./shop-ui";
import {
  payoutBreakdownLines, payoutDateLine, payoutStatusDetail, payoutStatusLabel, payoutStatusTone, payoutTitle,
} from "../utils/payout-history";
import type { SellerPayoutItem } from "../types/shop-types";

/**
 * Every payout to the seller (order, balance and bank / mobile money payouts) with a plain status,
 * and for an order payout the breakdown from the order total to what was paid. Figures are the
 * backend's; nothing is recomputed here.
 */
export function SellerPayoutHistory({ items }: { items: readonly SellerPayoutItem[] }) {
  const theme = useTheme();
  const card = { backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 14, gap: 8 } as const;
  return (
    <View style={card}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Ionicons name="cash-outline" size={16} color={theme.textSecondary} />
        <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }}>Payouts</ThemedText>
      </View>
      {items.length === 0 ? (
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          No payouts yet. Your earnings are paid out automatically once an order&apos;s hold period ends.
        </ThemedText>
      ) : items.map((item) => <PayoutRow key={item.id} item={item} />)}
    </View>
  );
}

function PayoutRow({ item }: { item: SellerPayoutItem }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const detail = payoutStatusDetail(item, formatMoney);
  const dateLine = payoutDateLine(item);
  const lines = item.breakdown ? payoutBreakdownLines(item.breakdown, item.amount) : [];
  return (
    <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 8 }}
      testID={`payout-${item.id}`}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <ThemedText style={{ color: theme.text, flex: 1 }}>{payoutTitle(item)}</ThemedText>
        <StatusPill status={payoutStatusTone(item.status)} label={payoutStatusLabel(item.status)} />
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
        <ThemedText type="small" style={{ color: theme.textSecondary, flex: 1 }}>{dateLine}</ThemedText>
        <ThemedText type="smallBold" style={{ color: theme.text }}>{formatMoney(item.amount)}</ThemedText>
      </View>
      {detail ? (
        <ThemedText type="small" style={{ color: theme.textSecondary }}>{detail}</ThemedText>
      ) : null}
      {lines.length > 0 ? (
        <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button"
          accessibilityLabel={open ? "Hide breakdown" : "Show breakdown"}>
          <ThemedText type="small" style={{ color: theme.primary }}>
            {open ? "Hide breakdown" : "Show breakdown"}
          </ThemedText>
        </Pressable>
      ) : null}
      {open ? lines.map((line) => (
        <View key={line.label} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
          <ThemedText type="small" style={{ color: theme.textSecondary, flex: 1 }}>{line.label}</ThemedText>
          <ThemedText type="small" style={{ color: theme.text }}>
            {line.deduct ? `−${formatMoney(line.money)}` : formatMoney(line.money)}
          </ThemedText>
        </View>
      )) : null}
    </View>
  );
}
