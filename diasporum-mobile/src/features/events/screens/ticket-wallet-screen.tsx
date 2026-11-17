/**
 * TicketWalletScreen — the events "Tickets" tab.
 * Route: /(app)/events/tickets
 * GET /me/tickets grouped by event; each ticket shows its QR (qrPayload),
 * the ticketCode as a readable fallback and a status chip. Tap → large QR.
 */

import React, { useCallback, useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useTicketApi } from "../hooks/use-ticket-api";
import { EventsHeader } from "../components/events-header";
import { EventsBottomNav } from "../components/events-bottom-nav";
import { EventsEmpty, EventsSkeleton } from "../components/event-states";
import { TicketCard } from "../components/ticket-ui";
import type { IssuedTicket } from "../types/ticket-types";
import { deviceTimezone, formatEventDate } from "../utils/event-time";
import { friendlyTicketMessage } from "../utils/ticket-errors";
import { groupTicketsByEvent } from "../utils/ticket-order-state";

export default function TicketWalletScreen() {
  const theme = useTheme();
  const router = useRouter();
  const ticketApi = useTicketApi();

  const [tickets, setTickets] = useState<IssuedTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enlarged, setEnlarged] = useState<IssuedTicket | null>(null);

  const load = useCallback(
    () =>
      ticketApi
        .myTickets()
        .then((r) => {
          setTickets(r.items);
          setError(null);
        })
        .catch((e: unknown) => setError(friendlyTicketMessage(e, "Couldn't load your tickets.")))
        .finally(() => {
          setLoading(false);
          setRefreshing(false);
        }),
    [ticketApi],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const sections = groupTicketsByEvent(tickets);

  return (
    <ThemedView style={[s.root, { backgroundColor: theme.backgroundElement }]}>
      <StatusBar style="auto" />
      <SafeAreaView style={s.root} edges={["top", "left", "right"]}>
        <EventsHeader
          title="Tickets"
          subtitle="Show the QR code at the door"
          actions={[
            {
              key: "orders",
              icon: "receipt-outline",
              label: "Orders",
              onPress: () => router.push("/(app)/events/orders" as never),
            },
            {
              key: "my",
              icon: "calendar-outline",
              label: "My events",
              onPress: () => router.push("/(app)/events/my" as never),
            },
          ]}
        />
        <SectionList
          sections={sections}
          keyExtractor={(t) => t.id}
          stickySectionHeadersEnabled={false}
          renderSectionHeader={({ section }) => (
            <Pressable
              onPress={() => router.push(`/(app)/events/${section.eventId}` as never)}
              accessibilityRole="link"
              accessibilityLabel={`Open ${section.eventTitle}`}
              style={s.sectionHeader}
            >
              <ThemedText style={s.sectionTitle} numberOfLines={2}>
                {section.eventTitle}
              </ThemedText>
              <ThemedText style={s.sectionSub} themeColor="textSecondary">
                {formatEventDate(section.eventStartsAt, deviceTimezone())} ·{" "}
                {section.data.length} ticket{section.data.length === 1 ? "" : "s"}
              </ThemedText>
            </Pressable>
          )}
          renderItem={({ item }) => <TicketCard ticket={item} onPress={() => setEnlarged(item)} />}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
              tintColor={BrandColors.primary}
            />
          }
          ListHeaderComponent={
            loading && !refreshing ? (
              <EventsSkeleton />
            ) : error ? (
              <View style={s.errorRow}>
                <ThemedText style={s.errorText} themeColor="textSecondary">
                  {error}
                </ThemedText>
                <Pressable onPress={() => void load()} accessibilityRole="button">
                  <ThemedText style={[s.retry, { color: theme.primary }]}>Retry</ThemedText>
                </Pressable>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            !loading && !error ? (
              <EventsEmpty
                title="No tickets yet"
                message="Tickets you get for events appear here, ready to show at the door."
                actionLabel="Browse events"
                onAction={() => router.replace("/(app)/events" as never)}
              />
            ) : undefined
          }
          contentContainerStyle={sections.length === 0 ? s.grow : s.listPad}
          showsVerticalScrollIndicator={false}
        />
      </SafeAreaView>
      <EventsBottomNav active="tickets" />

      <Modal
        visible={enlarged !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEnlarged(null)}
      >
        <Pressable
          style={s.modalBackdrop}
          onPress={() => setEnlarged(null)}
          accessibilityLabel="Close ticket"
        >
          {enlarged && (
            <View style={[s.modalCard, { backgroundColor: theme.background }]}>
              <ThemedText style={s.modalTitle} numberOfLines={2}>
                {enlarged.eventTitle}
              </ThemedText>
              <TicketCard ticket={enlarged} qrSize={240} />
              <ThemedText style={s.modalHint} themeColor="textSecondary">
                Turn up your screen brightness for scanning.
              </ThemedText>
            </View>
          )}
        </Pressable>
      </Modal>
    </ThemedView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  grow: { flexGrow: 1 },
  listPad: { paddingBottom: Spacing.three },
  sectionHeader: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    gap: 2,
  },
  sectionTitle: { fontSize: 20, fontWeight: "800", lineHeight: 26 },
  sectionSub: { fontSize: 14, lineHeight: 19 },
  errorRow: { alignItems: "center", gap: Spacing.two, paddingTop: Spacing.five, paddingHorizontal: Spacing.four },
  errorText: { fontSize: 14, textAlign: "center" },
  retry: { fontWeight: "700", fontSize: 14 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center",
    padding: Spacing.three,
  },
  modalCard: { borderRadius: BorderRadius.xl, paddingVertical: Spacing.three, gap: Spacing.two },
  modalTitle: { fontSize: 18, fontWeight: "800", paddingHorizontal: Spacing.three },
  modalHint: { fontSize: 13, textAlign: "center", paddingHorizontal: Spacing.three },
});
