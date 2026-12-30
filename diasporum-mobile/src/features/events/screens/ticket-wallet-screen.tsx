/**
 * TicketWalletScreen — the events "Tickets" tab.
 * Route: /(app)/events/tickets
 * GET /me/tickets grouped by event (upcoming first, then past and closed);
 * each ticket shows its QR (qrPayload) while valid, the ticketCode as a
 * readable fallback and a status chip. Tap → large QR. The last tickets the
 * server sent are kept on the phone, so the wallet still opens without signal.
 */

import React, { useCallback, useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";

import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useTicketApi } from "../hooks/use-ticket-api";
import { EventsHeader } from "../components/events-header";
import { EventsBottomNav } from "../components/events-bottom-nav";
import { EventsEmpty } from "../components/event-states";
import { NoticeBanner, TicketCard, TicketSkeleton } from "../components/ticket-ui";
import type { IssuedTicket } from "../types/ticket-types";
import { deviceTimezone, formatEventDate } from "../utils/event-time";
import { friendlyTicketMessage } from "../utils/ticket-errors";
import { groupTicketsByEvent, splitWalletGroups, type TicketGroup } from "../utils/ticket-order-state";
import { loadWalletTickets, saveWalletTickets } from "../utils/ticket-wallet-cache";
import { blackAlpha } from '@/constants/theme';

type WalletSection = TicketGroup & { kicker: string | null };

export default function TicketWalletScreen() {
  const theme = useTheme();
  const router = useRouter();
  const ticketApi = useTicketApi();
  const { session } = useSession();
  const userId = session?.me?.id ?? "";
  const { width } = useWindowDimensions();

  const [tickets, setTickets] = useState<IssuedTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The list on screen came from the phone's copy, not the server. */
  const [offline, setOffline] = useState(false);
  const [enlarged, setEnlarged] = useState<IssuedTicket | null>(null);

  const load = useCallback(
    () =>
      ticketApi
        .myTickets()
        .then((r) => {
          setTickets(r.items);
          setError(null);
          setOffline(false);
          void saveWalletTickets(userId, r.items);
        })
        .catch(async (e: unknown) => {
          const saved = await loadWalletTickets(userId);
          if (saved && saved.length > 0) {
            setTickets(saved);
            setOffline(true);
            setError(null);
          } else {
            setError(friendlyTicketMessage(e, "We couldn't load your tickets. Please try again."));
          }
        })
        .finally(() => {
          setLoading(false);
          setRefreshing(false);
        }),
    [ticketApi, userId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const { upcoming, past } = splitWalletGroups(groupTicketsByEvent(tickets));
  const sections: WalletSection[] = [
    ...upcoming.map((g, i) => ({ ...g, kicker: i === 0 && past.length > 0 ? "Upcoming" : null })),
    ...past.map((g, i) => ({ ...g, kicker: i === 0 ? "Past and closed" : null })),
  ];
  const qrSize = Math.min(260, Math.max(180, width - 96));

  return (
    <ThemedView style={[s.root, { backgroundColor: theme.backgroundElement }]}>
      <AppStatusBar />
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
            <View>
              {section.kicker ? (
                <ThemedText style={[TextStyles.overline, s.kicker]} themeColor="textSecondary">
                  {section.kicker.toUpperCase()}
                </ThemedText>
              ) : null}
              <Pressable
                onPress={() => router.push(`/(app)/events/${section.eventId}` as never)}
                accessibilityRole="link"
                accessibilityLabel={`Open ${section.eventTitle}`}
                style={s.sectionHeader}
              >
                <ThemedText style={s.sectionTitle}>{section.eventTitle}</ThemedText>
                <ThemedText style={s.sectionSub} themeColor="textSecondary">
                  {formatEventDate(section.eventStartsAt, deviceTimezone())} ·{" "}
                  {section.data.length} ticket{section.data.length === 1 ? "" : "s"}
                </ThemedText>
              </Pressable>
            </View>
          )}
          renderItem={({ item }) => <TicketCard ticket={item} onPress={() => setEnlarged(item)} />}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
              tintColor={theme.brand}
            />
          }
          ListHeaderComponent={
            loading && !refreshing ? (
              <TicketSkeleton count={2} label="Loading your tickets" />
            ) : error ? (
              <View style={s.errorRow}>
                <ThemedText style={s.errorText} themeColor="textSecondary" accessibilityRole="alert">
                  {error}
                </ThemedText>
                <Pressable onPress={() => void load()} accessibilityRole="button" accessibilityLabel="Try again" style={s.retryBtn}>
                  <ThemedText style={[s.retry, { color: theme.brand }]}>Try again</ThemedText>
                </Pressable>
              </View>
            ) : offline ? (
              <View style={s.offline}>
                <NoticeBanner
                  tone="info"
                  icon="cloud-offline-outline"
                  message="You're offline. These are the tickets last saved on this phone. Pull down to refresh when you have signal."
                />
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
        <View style={s.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setEnlarged(null)}
            accessibilityRole="button"
            accessibilityLabel="Close ticket"
          />
          {enlarged && (
            <View style={[s.modalCard, { backgroundColor: theme.background }]} accessibilityViewIsModal>
              <View style={s.modalHead}>
                <ThemedText style={s.modalTitle}>{enlarged.eventTitle}</ThemedText>
                <Pressable
                  onPress={() => setEnlarged(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Close ticket"
                  style={s.closeBtn}
                >
                  <Ionicons name="close" size={24} color={theme.text} />
                </Pressable>
              </View>
              <ScrollView showsVerticalScrollIndicator={false}>
                <TicketCard ticket={enlarged} qrSize={qrSize} />
                <ThemedText style={s.modalHint} themeColor="textSecondary">
                  Turn your screen brightness up for scanning. If the code won&apos;t scan, show the ticket code
                  to the person at the door.
                </ThemedText>
              </ScrollView>
            </View>
          )}
        </View>
      </Modal>
    </ThemedView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  grow: { flexGrow: 1 },
  listPad: { paddingBottom: Spacing.three },
  kicker: { paddingHorizontal: Spacing.three, paddingTop: Spacing.four },
  sectionHeader: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    gap: 2,
  },
  sectionTitle: { fontSize: 20, fontWeight: "800", lineHeight: 26 },
  sectionSub: { fontSize: 14, lineHeight: 19 },
  offline: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two },
  errorRow: { alignItems: "center", gap: Spacing.two, paddingTop: Spacing.five, paddingHorizontal: Spacing.four },
  errorText: { fontSize: 14, textAlign: "center" },
  retry: { fontWeight: "700", fontSize: 14 },
  retryBtn: { minHeight: 44, justifyContent: "center", paddingHorizontal: Spacing.three },
  modalBackdrop: {
    flex: 1,
    backgroundColor: blackAlpha(0.6),
    justifyContent: "center",
    padding: Spacing.three,
  },
  modalCard: { borderRadius: BorderRadius.xl, paddingVertical: Spacing.three, maxHeight: "92%" },
  modalHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.two,
    paddingLeft: Spacing.three,
    paddingBottom: Spacing.two,
  },
  modalTitle: { flex: 1, fontSize: 18, fontWeight: "800", lineHeight: 24, paddingTop: 10 },
  closeBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  modalHint: { fontSize: 13, lineHeight: 18, textAlign: "center", paddingHorizontal: Spacing.three },
});
