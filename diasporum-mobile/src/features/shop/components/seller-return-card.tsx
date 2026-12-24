/**
 * Seller view of one return request: requested items, buyer note, and the
 * decision / receive actions. Receiving can issue a partial refund — leave the
 * amount blank to refund the full returned value.
 */
import React, { useState } from "react";
import { TextInput, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useTheme } from "@/hooks/use-theme";
import { StatusPill } from "./shop-ui";
import { RefundRow } from "./order-seller-card";
import { returnReasonLabel } from "../utils/returns";
import { toMinor } from "../utils/money-input";
import type { ReturnRequestView } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

const DECIDABLE = ["REQUESTED", "UNDER_REVIEW"];
const RECEIVABLE = ["AWAITING_RETURN", "RETURN_IN_TRANSIT", "RECEIVED", "INSPECTED"];

export function SellerReturnCard({
  ret,
  canHandle,
  busy,
  currencyCode,
  exponent,
  onDecide,
  onReceive,
}: {
  ret: ReturnRequestView;
  /** SellerOrderDetail.allowedActions contains HANDLE_RETURNS. */
  canHandle: boolean;
  busy: boolean;
  currencyCode: string;
  exponent: number;
  onDecide: (approve: boolean, reason?: string) => void;
  /** `refundAmountMinor` undefined = full refund. */
  onReceive: (refundAmountMinor?: number) => void;
}) {
  const theme = useTheme();
  const [refund, setRefund] = useState("");
  const [declineReason, setDeclineReason] = useState("");

  const receive = () => {
    const amount = refund.trim() ? toMinor(refund, exponent) : undefined;
    if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) {
      appAlert("Refund amount", "Enter a positive amount, or leave it blank for a full refund.");
      return;
    }
    appAlert("Confirm receipt",
      amount === undefined
        ? "This marks the returned items as received and refunds the full returned amount."
        : `This marks the returned items as received and refunds ${refund.trim()} ${currencyCode}.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Confirm & refund", onPress: () => onReceive(amount) },
      ]);
  };

  return (
    <View style={{ borderWidth: 1, borderColor: theme.warning, borderRadius: 12, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }}>
          Return · {returnReasonLabel(ret.reasonCode)}
        </ThemedText>
        <StatusPill status={ret.status} />
      </View>
      {ret.items.map((item) => (
        <ThemedText key={item.orderItemId} type="small" style={{ color: theme.textSecondary }}>
          {item.quantity} × {item.productName} · wants {item.requestedResolution.toLowerCase()}
        </ThemedText>
      ))}
      {ret.description ? (
        <ThemedText type="small" style={{ color: theme.textSecondary }}>“{ret.description}”</ThemedText>
      ) : null}
      {ret.decisionReason ? (
        <ThemedText type="small" style={{ color: theme.text }}>Decision: {ret.decisionReason}</ThemedText>
      ) : null}
      {ret.refunds.map((r) => <RefundRow key={r.id} refund={r} />)}

      {canHandle && DECIDABLE.includes(ret.status) ? (
        <View style={{ gap: 8 }}>
          <TextInput value={declineReason} onChangeText={setDeclineReason} maxLength={500}
            placeholder="Reason (shown to the buyer if you decline)" placeholderTextColor={theme.textMuted}
            style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 10,
              paddingHorizontal: 12, paddingVertical: 9, color: theme.text }} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Approve" loading={busy} onPress={() => onDecide(true)} />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Decline" variant="secondary" loading={busy}
                onPress={() => onDecide(false, declineReason.trim() || "Declined by seller")} />
            </View>
          </View>
        </View>
      ) : null}
      {canHandle && RECEIVABLE.includes(ret.status) ? (
        <View style={{ gap: 8 }}>
          <TextInput value={refund} onChangeText={setRefund} keyboardType="decimal-pad"
            placeholder={`Refund amount in ${currencyCode} (blank = full refund)`}
            placeholderTextColor={theme.textMuted}
            style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 10,
              paddingHorizontal: 12, paddingVertical: 9, color: theme.text }} />
          <PrimaryButton label="Received — issue refund" loading={busy} onPress={receive} />
        </View>
      ) : null}
    </View>
  );
}
