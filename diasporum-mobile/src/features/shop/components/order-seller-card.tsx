/**
 * Buyer order detail — one seller order: items, shipments with tracking,
 * refunds, return requests and the buyer actions the backend allows
 * (request return, confirm received, review shop, message seller, report a
 * problem to the marketplace / view the open case).
 */
import React from "react";
import { Image } from "expo-image";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Linking from "expo-linking";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { formatMoney, ShipmentStatusPill, StatusPill } from "./shop-ui";
import {
  awaitsBuyerConfirmation,
  BUYER_CANCEL_LABEL,
  BUYER_CONFIRM_NOTE,
  buyerLateNote,
  buyerShipmentProblem,
  hasUndispatchedItems,
  refundBadge,
  shipByNote,
} from "../utils/fulfilment";
import { returnReasonLabel } from "../utils/returns";
import { refundStatusLabel } from "../utils/payment-labels";
import { orderCaseAction } from "../utils/cases";
import type { RefundView, ReturnRequestView, SellerOrderView, Shipment } from "../types/shop-types";
import { shownVariantLabel } from "../utils/variant-label";

// Refund state lives in `refundStatus`, not in the fulfilment status (mirrors OrderService.DELIVERED_STATES).
const REVIEWABLE = ["DELIVERED", "PARTIALLY_RETURNED", "RETURNED"];

export function OrderSellerCard({
  sellerOrder: so,
  acting,
  onReviewItem,
  onReviewShop,
  onMessage,
  onRequestReturn,
  onConfirmDelivery,
  onOpenCase,
  onViewCase,
  onCancelUnshipped,
}: {
  sellerOrder: SellerOrderView;
  acting: boolean;
  onReviewItem: (orderItemId: string, productName: string) => void;
  onReviewShop: () => void;
  onMessage: () => void;
  onRequestReturn: () => void;
  onConfirmDelivery: () => void;
  onOpenCase: () => void;
  onViewCase: (caseId: string) => void;
  /** Cancel what the seller did not ship by the ship-by date (asks for confirmation, then refunds). */
  onCancelUnshipped: () => void;
}) {
  const theme = useTheme();
  const link = { color: theme.brand } as const;
  const caseAction = orderCaseAction(so);
  const refund = refundBadge(so.refundStatus);
  const shipBy = so.canCancelUnshipped ? null
    : shipByNote(so.shipBy, so.status, hasUndispatchedItems(so.items));
  return (
    <View style={{ backgroundColor: theme.backgroundElement, borderRadius: 14, padding: 14, gap: 10 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }}>{so.shopName}</ThemedText>
        <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
          {refund ? <StatusPill status={refund} /> : null}
          <StatusPill status={so.status} />
        </View>
      </View>
      {shipBy ? (
        <ThemedText type="small" style={{ color: shipBy.overdue ? theme.warning : theme.textSecondary }}>
          {shipBy.text}
        </ThemedText>
      ) : null}
      {so.items.map((item) => (
        <View key={item.id} style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
          <Image transition={150} source={{ uri: item.imageUrl ?? undefined }}
            style={{ width: 44, height: 55, borderRadius: 8, backgroundColor: theme.backgroundSelected }} />
          <View style={{ flex: 1 }}>
            <ThemedText numberOfLines={2} style={{ color: theme.text }}>{item.productName}</ThemedText>
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              ×{item.quantity}{shownVariantLabel(item.variantLabel) ? ` · ${shownVariantLabel(item.variantLabel)}` : ""}
            </ThemedText>
            {item.cancelledQuantity > 0 ? (
              <ThemedText type="small" style={{ color: theme.error }}>
                {item.cancelledQuantity >= item.quantity ? "Cancelled" : `${item.cancelledQuantity} cancelled`}
              </ThemedText>
            ) : null}
            {!item.reviewed && REVIEWABLE.includes(so.status) ? (
              <Pressable onPress={() => onReviewItem(item.id, item.productName)}>
                <ThemedText type="small" style={link}>Review this item</ThemedText>
              </Pressable>
            ) : null}
          </View>
          <ThemedText style={{ color: theme.text }}>{formatMoney(item.lineTotal)}</ThemedText>
        </View>
      ))}

      {so.shipments.map((shipment) => <ShipmentBlock key={shipment.id} shipment={shipment} />)}

      {so.canConfirmDelivery && awaitsBuyerConfirmation(so.status, so.shipments) ? (
        <ThemedText type="small" style={{ color: theme.text }}>{BUYER_CONFIRM_NOTE}</ThemedText>
      ) : null}

      {so.canCancelUnshipped ? (
        <View style={{ gap: 8, backgroundColor: theme.warningSurface, borderRadius: 10, padding: 12 }}>
          <ThemedText type="small" style={{ color: theme.text }}>{buyerLateNote(so.shipBy)}</ThemedText>
          <Pressable onPress={onCancelUnshipped} disabled={acting} accessibilityRole="button"
            accessibilityLabel={BUYER_CANCEL_LABEL}
            style={({ pressed }) => ({
              flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
              borderRadius: 10, paddingVertical: 10, backgroundColor: theme.errorSurface,
              opacity: pressed || acting ? 0.7 : 1,
            })}>
            <Ionicons name="close-circle-outline" size={16} color={theme.error} />
            <ThemedText type="smallBold" style={{ color: theme.error }}>{BUYER_CANCEL_LABEL}</ThemedText>
          </Pressable>
        </View>
      ) : null}

      {so.canConfirmDelivery ? (
        <Pressable onPress={onConfirmDelivery} disabled={acting} accessibilityRole="button"
          style={({ pressed }) => ({
            flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
            borderRadius: 10, paddingVertical: 10, backgroundColor: theme.successSurface,
            opacity: pressed || acting ? 0.7 : 1,
          })}>
          <Ionicons name="checkmark-done-outline" size={16} color={theme.success} />
          <ThemedText type="smallBold" style={{ color: theme.success }}>Confirm received</ThemedText>
        </Pressable>
      ) : null}

      {caseAction?.kind === "view" ? (
        <Pressable onPress={() => onViewCase(caseAction.caseId)} accessibilityRole="button"
          style={({ pressed }) => ({
            flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10,
            paddingHorizontal: 12, paddingVertical: 10, backgroundColor: theme.warningSurface,
            opacity: pressed ? 0.8 : 1,
          })}>
          <Ionicons name="shield-checkmark-outline" size={16} color={theme.warning} />
          <ThemedText type="smallBold" style={{ color: theme.warning, flex: 1 }}>
            Case open — view
          </ThemedText>
          <Ionicons name="chevron-forward" size={14} color={theme.warning} />
        </Pressable>
      ) : null}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14, borderTopWidth: 1,
        borderTopColor: theme.border, paddingTop: 10 }}>
        {so.canRequestReturn ? (
          <Pressable onPress={onRequestReturn} disabled={acting}>
            <ThemedText type="small" style={link}>Request return</ThemedText>
          </Pressable>
        ) : null}
        {so.canReviewShop && !so.shopReviewed ? (
          <Pressable onPress={onReviewShop}>
            <ThemedText type="small" style={link}>Review this shop</ThemedText>
          </Pressable>
        ) : null}
        {so.sellerUserId ? (
          <Pressable onPress={onMessage}>
            <ThemedText type="small" style={link}>Message seller</ThemedText>
          </Pressable>
        ) : null}
        {caseAction?.kind === "open" ? (
          <Pressable onPress={onOpenCase} disabled={acting}>
            <ThemedText type="small" style={link}>Report a problem</ThemedText>
          </Pressable>
        ) : null}
      </View>

      {so.returns.map((ret) => <ReturnBlock key={ret.id} ret={ret} />)}
      {so.refunds.length > 0 ? (
        <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 10 }}>
          <ThemedText type="smallBold" style={{ color: theme.text }}>Refunds</ThemedText>
          {so.refunds.map((refund) => <RefundRow key={refund.id} refund={refund} />)}
        </View>
      ) : null}
    </View>
  );
}

function ShipmentBlock({ shipment }: { shipment: Shipment }) {
  const theme = useTheme();
  const events = shipment.events ?? [];
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 10 }}>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <Ionicons name="cube-outline" size={16} color={theme.brand} />
        <ThemedText type="small" style={{ color: theme.text, flex: 1 }}>
          {[shipment.carrierName, shipment.trackingNumber].filter(Boolean).join(" · ") || "Shipment"}
        </ThemedText>
        <ShipmentStatusPill status={shipment.status} />
      </View>
      {buyerShipmentProblem(shipment.status) ? (
        <ThemedText type="small" style={{ color: theme.error }}>{buyerShipmentProblem(shipment.status)}</ThemedText>
      ) : null}
      {shipment.trackingUrl ? (
        <Pressable onPress={() => void Linking.openURL(shipment.trackingUrl!)}>
          <ThemedText type="small" style={{ color: theme.brand }}>Track shipment</ThemedText>
        </Pressable>
      ) : null}
      {events.length > 0 ? (
        <View style={{ marginTop: 2 }}>
          {events.map((event, index) => (
            <View key={`${event.eventCode}-${event.occurredAt}`} style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ alignItems: "center", width: 14 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 5,
                  backgroundColor: index === 0 ? theme.brand : theme.textMuted }} />
                {index < events.length - 1 ? (
                  <View style={{ flex: 1, width: 1.5, backgroundColor: theme.border }} />
                ) : null}
              </View>
              <View style={{ flex: 1, paddingBottom: index < events.length - 1 ? 10 : 0 }}>
                <ThemedText type="small" style={{ color: theme.text }}>
                  {event.description}{event.location ? ` — ${event.location}` : ""}
                </ThemedText>
                <ThemedText type="small" style={{ color: theme.textMuted }}>
                  {event.occurredAt.slice(0, 16).replace("T", " ")}
                </ThemedText>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function RefundRow({ refund }: { refund: RefundView }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <View style={{ flex: 1 }}>
        <ThemedText type="small" style={{ color: theme.text }}>
          {formatMoney(refund.amount)} · {refund.createdAt.slice(0, 10)}
        </ThemedText>
        {refund.reason ? (
          <ThemedText type="small" style={{ color: theme.textSecondary }}>{refund.reason}</ThemedText>
        ) : null}
      </View>
      <StatusPill status={refund.status} label={refundStatusLabel(refund.status)} />
    </View>
  );
}

export function ReturnBlock({ ret }: { ret: ReturnRequestView }) {
  const theme = useTheme();
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 10 }}>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <Ionicons name="return-down-back-outline" size={14} color={theme.warning} />
        <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }}>
          Return · {returnReasonLabel(ret.reasonCode)}
        </ThemedText>
        <StatusPill status={ret.status} />
      </View>
      {ret.items.map((item) => (
        <ThemedText key={item.orderItemId} type="small" style={{ color: theme.textSecondary }}>
          {item.quantity} × {item.productName} · {item.requestedResolution.toLowerCase()}
        </ThemedText>
      ))}
      {ret.description ? (
        <ThemedText type="small" style={{ color: theme.textSecondary }}>“{ret.description}”</ThemedText>
      ) : null}
      {ret.decisionReason ? (
        <ThemedText type="small" style={{ color: theme.text }}>Seller: {ret.decisionReason}</ThemedText>
      ) : null}
      {ret.refunds.map((refund) => <RefundRow key={refund.id} refund={refund} />)}
    </View>
  );
}
