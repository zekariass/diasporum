/**
 * FeePreview — "what the buyer pays / what you receive" for one ticket type,
 * priced by the server's quote (nothing is computed on the phone). A quote is
 * only possible for an active type on a published, ticketed event, so for a new
 * or paused type (or if the quote fails) the card falls back to a plain-words
 * description of the event's fee model.
 */

import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { createTicketApi } from "../services/ticket-api";
import type { FeePaidBy } from "../types/ticket-types";
import { FEE_RECEIVE_NOTE, feeModelLabel, feePreviewFromQuote, type FeePreview } from "../utils/ticketing-setup";
import { money } from "../utils/ticket-sales";
import { SummaryRow } from "./ticket-ui";

export function FeePreviewCard({
  eventId,
  ticketTypeId,
  currencyCode,
  feeModel,
  priceChanged = false,
}: {
  eventId: string;
  /** Existing, active type to quote; omit for a type that isn't saved yet. */
  ticketTypeId?: string;
  currencyCode: string;
  /** The event's effective fee model. */
  feeModel: FeePaidBy;
  /** The price field was edited: the quote shows the saved price, not the new one. */
  priceChanged?: boolean;
}) {
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createTicketApi(apiClient), [apiClient]);
  const [preview, setPreview] = useState<FeePreview | null>(null);

  useEffect(() => {
    if (!ticketTypeId) return;
    let live = true;
    Promise.resolve()
      .then(() => api.quote(eventId, ticketTypeId, 1))
      .then((q) => {
        if (live && q) setPreview(feePreviewFromQuote(q));
      })
      .catch(() => {
        if (live) setPreview(null);
      });
    return () => {
      live = false;
    };
  }, [api, eventId, ticketTypeId]);

  const model = (preview?.feeModel as FeePaidBy | undefined) ?? feeModel;
  return (
    <View
      style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
      accessibilityLabel="Fee preview"
    >
      <ThemedText style={styles.title}>Fees on this ticket</ThemedText>
      {preview ? (
        <View>
          <SummaryRow label="Ticket price" value={money(preview.ticketPrice, currencyCode)} />
          {preview.bookingFee > 0 ? (
            <SummaryRow label="Booking fee added for the buyer" value={money(preview.bookingFee, currencyCode)} />
          ) : null}
          <SummaryRow label="Buyer pays" value={money(preview.buyerPays, currencyCode)} emphasis />
          {preview.youReceive != null ? (
            <SummaryRow label="You receive" value={money(preview.youReceive, currencyCode)} emphasis />
          ) : null}
          {priceChanged ? (
            <ThemedText style={styles.note} themeColor="textSecondary">
              This is for the price saved now. Save to see the new price.
            </ThemedText>
          ) : null}
        </View>
      ) : null}
      <ThemedText style={styles.note} themeColor="textSecondary">
        {feeModelLabel(model)}: {FEE_RECEIVE_NOTE[model]}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: BorderRadius.lg, padding: Spacing.three, gap: Spacing.one },
  title: { fontSize: 14, lineHeight: 20, fontWeight: "800" },
  note: { fontSize: 13, lineHeight: 18 },
});
