/**
 * EventDetailScreen — full event view with RSVP controls, save/unsave,
 * participant preview, organizer info and manager lifecycle actions.
 * Ticketed events (non-empty GET /ticket-types) also get a Tickets section,
 * a real price chip and a sticky "Get tickets" bar that opens the picker and
 * continues to checkout after the reservation.
 * Route: /(app)/events/[id]
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { safeBack } from "@/core/navigation/safe-back";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { AppAlert, useAppAlert } from "@/shared/components/app-alert";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { createEventApi } from "../services/event-api";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { type ThemeTokens, blackAlpha } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import type { EventDetail, RsvpStatus } from "../types/event-types";
import { eventDayBadge, formatEventDate } from "../utils/event-time";
import {
  addEventToCalendar,
  hasCalendarEntry,
} from "../utils/event-calendar";
import { EventCover } from "../components/event-cover";
import { TicketPickerSheet } from "../components/ticket-picker-sheet";
import { useTicketApi } from "../hooks/use-ticket-api";
import type { Reservation, TicketType } from "../types/ticket-types";
import {
  allUnavailable,
  availability,
  formatPrice,
  priceSummary,
} from "../utils/ticket-order-state";

// Must stay within the moderation module's accepted reason set
// (ModerationService.REASONS) or the backend rejects with INVALID_REPORT_REASON.
const REPORT_REASONS = [
  "SPAM",
  "SCAM",
  "HARASSMENT",
  "MISINFORMATION",
  "OTHER",
] as const;

export default function EventDetailScreen() {
  const s = useThemedStyles(createS);
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { apiClient } = useSession();
  const eventApi = React.useMemo(() => createEventApi(apiClient), [apiClient]);
  const ticketApi = useTicketApi();
  const { show: showAlert, alertProps } = useAppAlert();

  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [ticketTypes, setTicketTypes] = useState<TicketType[]>([]);
  const [myTicketCount, setMyTicketCount] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [resumeBusy, setResumeBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rsvpBusy, setRsvpBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [participantNames, setParticipantNames] = useState<string[]>([]);
  const [calAdded, setCalAdded] = useState(false);
  const calBusy = useRef(false);
  // Snapshot at mount: "started" only needs an approximate current time.
  const [now] = useState(() => Date.now());

  // Whether this device already added the event to the user's calendar.
  useEffect(() => {
    let live = true;
    void hasCalendarEntry(id).then((v) => {
      if (live) setCalAdded(v);
    });
    return () => {
      live = false;
    };
  }, [id]);

  // State updates live in promise continuations so the mount effect never
  // sets state synchronously (react-hooks/set-state-in-effect).
  const load = useCallback(() => {
    return Promise.all([
      eventApi.eventDetail(id),
      eventApi.participants(id, undefined, 0, 6).catch(() => null),
      // Ticketing is optional: an empty list means "not on sale" (RSVP event).
      ticketApi.ticketTypes(id).catch(() => ({ items: [] as TicketType[] })),
      ticketApi.myTickets({ eventId: id }).catch(() => null),
    ])
      .then(([d, participants, types, mine]) => {
        setDetail(d);
        setTicketTypes(types.items);
        setMyTicketCount(
          (mine?.items ?? []).filter(
            (t) => t.status === "VALID" || t.status === "CHECKED_IN",
          ).length,
        );
        setParticipantNames(
          (participants?.items ?? []).map(
            (p) => p.profile.displayName ?? p.profile.username,
          ),
        );
        setError(null);
      })
      .catch((e: unknown) => {
        setError(
          ApiError.isApiError(e) ? e.userMessage : "Failed to load event.",
        );
      })
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  }, [eventApi, ticketApi, id]);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshTicketTypes = useCallback(() => {
    void ticketApi
      .ticketTypes(id)
      .then((r) => setTicketTypes(r.items))
      .catch(() => undefined);
  }, [ticketApi, id]);

  const onReserved = useCallback(
    (reservation: Reservation, promoCode: string | null) => {
      setPickerOpen(false);
      const params = new URLSearchParams({
        eventId: reservation.eventId,
        expiresAt: reservation.expiresAt,
        ticketTypeId: reservation.ticketTypeId,
        quantity: String(reservation.quantity),
      });
      if (promoCode) params.set("promo", promoCode);
      router.push(
        `/(app)/events/checkout/${reservation.id}?${params.toString()}` as never,
      );
    },
    [router],
  );

  // "Get tickets" resumes an in-flight checkout (hold or unpaid order left
  // from an earlier visit) instead of taking a second hold; only when there
  // is nothing to resume does the picker open.
  const openTicketFlow = useCallback(async () => {
    if (resumeBusy) return;
    setResumeBusy(true);
    try {
      const r = await ticketApi.resumeCheckout(id);
      if (r.reservation) {
        const params = new URLSearchParams({
          eventId: r.reservation.eventId,
          expiresAt: r.reservation.expiresAt,
          ticketTypeId: r.reservation.ticketTypeId,
          quantity: String(r.reservation.quantity),
        });
        if (r.orderId) params.set("orderId", r.orderId);
        router.push(
          `/(app)/events/checkout/${r.reservation.id}?${params.toString()}` as never,
        );
        return;
      }
      setPickerOpen(true);
    } catch {
      // The resume check must not block buying — fall back to the picker.
      setPickerOpen(true);
    } finally {
      setResumeBusy(false);
    }
  }, [ticketApi, id, resumeBusy, router]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void load();
  }, [load]);

  const setRsvp = useCallback(
    async (status: RsvpStatus) => {
      if (rsvpBusy) return;
      setRsvpBusy(true);
      setActionError(null);
      try {
        const r = await eventApi.setRsvp(id, status);
        setDetail(
          (prev) =>
            prev && {
              ...prev,
              myRsvp: r.status,
              counts: r.counts,
            },
        );
        if (r.status === "WAITLISTED") {
          Alert.alert(
            "Waitlisted",
            "This event is full — you were added to the waitlist.",
          );
        }
      } catch (e) {
        setActionError(
          ApiError.isApiError(e)
            ? e.userMessage
            : "Could not update your RSVP.",
        );
      } finally {
        setRsvpBusy(false);
        void load();
      }
    },
    [eventApi, id, rsvpBusy, load],
  );

  const removeRsvp = useCallback(async () => {
    if (rsvpBusy) return;
    setRsvpBusy(true);
    setActionError(null);
    try {
      const r = await eventApi.removeRsvp(id);
      setDetail((prev) => prev && { ...prev, myRsvp: null, counts: r.counts });
    } catch (e) {
      setActionError(
        ApiError.isApiError(e) ? e.userMessage : "Could not remove your RSVP.",
      );
    } finally {
      setRsvpBusy(false);
    }
  }, [eventApi, id, rsvpBusy]);

  const toggleSave = useCallback(async () => {
    if (!detail) return;
    const saving = !detail.saved;
    setDetail((prev) => prev && { ...prev, saved: saving });
    try {
      if (saving) await eventApi.saveEvent(id);
      else await eventApi.unsaveEvent(id);
    } catch {
      setDetail((prev) => prev && { ...prev, saved: !saving });
      setActionError("Could not update saved events.");
    }
  }, [detail, eventApi, id]);

  const publish = useCallback(async () => {
    try {
      await eventApi.publishEvent(id);
      void load();
    } catch (e) {
      setActionError(
        ApiError.isApiError(e) ? e.userMessage : "Could not publish the event.",
      );
    }
  }, [eventApi, id, load]);

  const cancelEvent = useCallback(() => {
    const confirmCancel = (reason?: string) => {
      eventApi
        .cancelEvent(id, reason || undefined)
        .then(() => load())
        .catch((e) =>
          setActionError(
            ApiError.isApiError(e)
              ? e.userMessage
              : "Could not cancel the event.",
          ),
        );
    };
    if (Platform.OS === "ios" && typeof Alert.prompt === "function") {
      Alert.prompt(
        "Cancel event",
        "Attendees will no longer be able to join. Optionally state the reason.",
        [
          { text: "Abort", style: "cancel" },
          {
            text: "Cancel event",
            style: "destructive",
            onPress: (reason?: string) => confirmCancel(reason),
          },
        ],
      );
    } else {
      Alert.alert(
        "Cancel event?",
        "Attendees will no longer be able to join this event.",
        [
          { text: "Abort", style: "cancel" },
          {
            text: "Cancel event",
            style: "destructive",
            onPress: () => confirmCancel(),
          },
        ],
      );
    }
  }, [eventApi, id, load]);

  const deleteEvent = useCallback(() => {
    Alert.alert("Delete event?", "This cannot be undone.", [
      { text: "Abort", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          eventApi
            .deleteEvent(id)
            .then(() => {
              if (router.canGoBack()) router.back();
              else router.replace("/(app)/events" as never);
            })
            .catch((e) =>
              setActionError(
                ApiError.isApiError(e)
                  ? e.userMessage
                  : "Could not delete the event.",
              ),
            );
        },
      },
    ]);
  }, [eventApi, id, router]);

  const report = useCallback(() => {
    Alert.alert("Report event", "Why are you reporting this event?", [
      ...REPORT_REASONS.map((r) => ({
        text:
          r === "MISINFORMATION"
            ? "Misinformation"
            : r.charAt(0) + r.slice(1).toLowerCase(),
        onPress: () => {
          eventApi
            .reportEvent(id, r)
            .then(() =>
              Alert.alert("Reported", "Thanks — our team will review it."),
            )
            .catch((e) =>
              setActionError(
                ApiError.isApiError(e)
                  ? e.userMessage
                  : "Could not report the event.",
              ),
            );
        },
      })),
      { text: "Abort", style: "cancel" },
    ]);
  }, [eventApi, id]);

  const openLink = useCallback(async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      setActionError("Unable to open the link.");
    }
  }, []);

  const share = useCallback(async () => {
    if (!detail) return;
    const e = detail.event;
    const when = formatEventDate(e.startsAt, e.timezone);
    try {
      await Share.share({
        message: `${e.title} — ${when}\ndiasporummobile://events/${e.id}`,
      });
    } catch {
      // User dismissed the sheet or no share target — not an error.
    }
  }, [detail]);

  // Plain function (not useCallback) so the "Add anyway" action below can
  // re-invoke it with force=true without a self-referencing dependency.
  const addToCalendar = async (force = false) => {
    if (!detail || calBusy.current) return;
    calBusy.current = true;
    try {
      const e = detail.event;
      const result = await addEventToCalendar({
        id: e.id,
        title: e.title,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        timezone: e.timezone,
        location:
          e.eventMode === "ONLINE_EXTERNAL" ? null : e.locationName,
        url: e.eventMode === "ONLINE_EXTERNAL" ? e.externalUrl : null,
        description: e.description,
        force,
      });
      if (result === "added") {
        setCalAdded(true);
        showAlert({
          tone: "success",
          title: "Added",
          message: "The event was added to your calendar.",
        });
      } else if (result === "duplicate") {
        setCalAdded(true);
        // "Add anyway" covers the case where the user deleted the calendar
        // entry by hand — the stored marker would otherwise block re-adding.
        showAlert({
          tone: "info",
          title: "Already in your calendar",
          message: "This event was already added to your calendar.",
          actions: [
            { label: "Not now", style: "cancel" },
            {
              label: "Add anyway",
              onPress: () => void addToCalendar(true),
            },
          ],
        });
      } else if (result === "denied") {
        // iOS only prompts once — a second tap can no longer re-ask, so offer
        // a deep link into the app's Settings page.
        showAlert({
          tone: "warning",
          title: "Calendar access needed",
          message:
            "Allow Diasporum to add events to your calendar in Settings.",
          actions: [
            { label: "Not now", style: "cancel" },
            {
              label: "Open Settings",
              style: "primary",
              onPress: () => void Linking.openSettings(),
            },
          ],
        });
      } else {
        setActionError("No writable calendar found on this device.");
      }
    } finally {
      calBusy.current = false;
    }
  };

  if (loading) return <LoadingScreen />;
  if (error || !detail)
    return <ErrorState message={error ?? "Event not found."} onRetry={load} />;

  const e = detail.event;
  const cancelled = e.cancelledAt !== null;
  const isDraft = e.status === "DRAFT";
  const started = new Date(e.startsAt).getTime() < now;
  const rsvpBlocked = cancelled || isDraft || started;
  const isOnline = e.eventMode === "ONLINE_EXTERNAL";
  const dayBadge = eventDayBadge(e.startsAt, e.timezone);
  const organizerName = detail.businessAccountName
    ? detail.businessAccountName
    : detail.organizer
      ? (detail.organizer.displayName ?? `@${detail.organizer.username}`)
      : "Diasporum member";
  const organizerInitial =
    (detail.organizer?.displayName ?? detail.organizer?.username ?? "D")
      .trim()
      .charAt(0)
      .toUpperCase() || "D";
  const spotsLeft =
    e.capacity !== null ? Math.max(e.capacity - detail.counts.going, 0) : null;
  const capacityFill =
    e.capacity !== null && e.capacity > 0
      ? Math.min(detail.counts.going / e.capacity, 1)
      : 0;
  const ticketed = ticketTypes.length > 0;
  const priceText = priceSummary(ticketTypes);
  const soldOut = ticketed && allUnavailable(ticketTypes);
  const canBuy = ticketed && !cancelled && !isDraft && !soldOut;
  // Same urgency rule as the list card: nearly full or already waitlisting.
  const fewSpotsLeft =
    !cancelled &&
    !isDraft &&
    e.capacity !== null &&
    e.capacity > 0 &&
    (detail.counts.waitlisted > 0 || detail.counts.going / e.capacity >= 0.8);

  return (
    <ThemedView style={s.root}>
      <StatusBar style="light" />
      <ScrollView
        style={s.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={theme.brand}
          />
        }
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: Spacing.five + insets.bottom + (ticketed ? 96 : 0),
        }}
      >
        {/* Full-bleed hero cover; the scrim keeps the status bar and the
            floating nav readable over any image */}
        <View style={s.coverWrap}>
          <EventCover
            eventId={e.id}
            coverMediaId={e.coverMediaId}
            style={s.cover}
          />
          <LinearGradient
            colors={[blackAlpha(0.45), "transparent"]}
            style={s.coverScrim}
            pointerEvents="none"
          />
          {fewSpotsLeft && (
            <View style={s.urgencyBadge}>
              <Ionicons name="flame" size={11} color={theme.success} />
              <ThemedText style={s.urgencyText}>Few spots left</ThemedText>
            </View>
          )}
          {e.visibilityScope === "COUNTRY" && !fewSpotsLeft && (
            <View style={s.scopeBadge}>
              <Ionicons
                name="globe-outline"
                size={11}
                color={theme.staticWhite}
              />
              <ThemedText style={s.scopeBadgeText}>Country-wide</ThemedText>
            </View>
          )}
          <DateBadge day={dayBadge.day} month={dayBadge.month} />
        </View>

        <View style={s.content}>

          {/* Status banners */}
          {cancelled && (
            <View
              style={[s.banner, { backgroundColor: theme.dangerSubtle }]}
            >
              <Ionicons
                name="alert-circle"
                size={18}
                color={theme.danger}
              />
              <View style={s.bannerText}>
                <ThemedText
                  style={[s.bannerTitle, { color: theme.danger }]}
                >
                  Cancelled
                </ThemedText>
                {e.cancelReason ? (
                  <ThemedText
                    style={[s.bannerBody, { color: theme.danger }]}
                  >
                    {e.cancelReason}
                  </ThemedText>
                ) : null}
              </View>
            </View>
          )}
          {isDraft && !cancelled && (
            <View
              style={[
                s.banner,
                { backgroundColor: theme.warningSubtle },
              ]}
            >
              <Ionicons
                name="eye-off-outline"
                size={18}
                color={theme.warning}
              />
              <ThemedText
                style={[s.bannerTitle, { color: theme.warning }]}
              >
                Draft — only you can see this event
              </ThemedText>
            </View>
          )}
          {started && !cancelled && !isDraft && (
            <View
              style={[
                s.banner,
                { backgroundColor: theme.backgroundElement },
              ]}
            >
              <Ionicons
                name="time-outline"
                size={18}
                color={theme.textSecondary}
              />
              <ThemedText
                style={[s.bannerTitle, { color: theme.textSecondary }]}
              >
                This event has started — RSVPs are closed
              </ThemedText>
            </View>
          )}

          {/* Title + quick facts */}
          <View style={s.titleBlock}>
            <ThemedText style={s.title}>{e.title}</ThemedText>
            <View style={s.chipRow}>
              {detail.category && (
                <View
                  style={[s.chip, { backgroundColor: theme.primarySurface }]}
                >
                  <ThemedText style={[s.chipText, { color: theme.primary }]}>
                    {detail.category.displayName}
                  </ThemedText>
                </View>
              )}
              {priceText && (
                <View style={[s.chip, { backgroundColor: theme.successSurface }]}>
                  <ThemedText style={[s.chipText, { color: theme.success }]}>
                    {priceText}
                  </ThemedText>
                </View>
              )}
              <View
                style={[s.chip, { backgroundColor: theme.backgroundElement }]}
              >
                <ThemedText style={s.chipText} themeColor="textSecondary">
                  {e.visibilityScope === "COUNTRY"
                    ? "Country-wide"
                    : "Community"}
                </ThemedText>
              </View>
            </View>
          </View>

          {/* Host */}
          <View style={s.hostRow}>
            <View
              style={[s.hostAvatar, { backgroundColor: theme.primarySurface }]}
            >
              {detail.businessAccountName ? (
                <Ionicons
                  name="business-outline"
                  size={16}
                  color={theme.primary}
                />
              ) : (
                <ThemedText style={[s.hostInitial, { color: theme.primary }]}>
                  {organizerInitial}
                </ThemedText>
              )}
            </View>
            <View style={s.hostBody}>
              <ThemedText style={s.hostLabel} themeColor="textSecondary">
                Hosted by
              </ThemedText>
              <ThemedText style={s.hostName}>{organizerName}</ThemedText>
            </View>
          </View>

          {/* Details — when / where / who's coming */}
          <View>
            <InfoRow icon="calendar-outline">
              <ThemedText style={s.infoValue}>
                {formatEventDate(e.startsAt, e.timezone)}
                {e.endsAt
                  ? ` → ${formatEventDate(e.endsAt, e.timezone)}`
                  : ""}
              </ThemedText>
              <ThemedText style={s.infoSub} themeColor="textSecondary">
                {e.timezone}
              </ThemedText>
              {!isDraft && (
                <Pressable
                  onPress={() => void addToCalendar()}
                  accessibilityRole="button"
                  accessibilityLabel={
                    calAdded ? "Already added to calendar" : "Add to calendar"
                  }
                  hitSlop={6}
                  style={({ pressed }) => [
                    s.calendarPill,
                    {
                      backgroundColor: calAdded
                        ? theme.successSurface
                        : theme.primarySurface,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Ionicons
                    name={calAdded ? "checkmark-circle" : "calendar-outline"}
                    size={15}
                    color={calAdded ? theme.success : theme.primary}
                  />
                  <ThemedText
                    style={[
                      s.calendarPillText,
                      { color: calAdded ? theme.success : theme.primary },
                    ]}
                  >
                    {calAdded ? "Added to calendar" : "Add to calendar"}
                  </ThemedText>
                </Pressable>
              )}
            </InfoRow>

            {((isOnline && e.externalUrl) || e.locationName) && <RowDivider />}
            {isOnline && e.externalUrl ? (
              <InfoRow icon="link-outline">
                <Pressable
                  onPress={() => void openLink(e.externalUrl as string)}
                  style={s.linkRow}
                >
                  <ThemedText style={s.link} numberOfLines={1}>
                    {e.externalUrl}
                  </ThemedText>
                  <Ionicons
                    name="open-outline"
                    size={14}
                    color={theme.brand}
                  />
                </Pressable>
              </InfoRow>
            ) : e.locationName ? (
              <InfoRow icon="location-outline">
                <ThemedText style={s.infoValue}>{e.locationName}</ThemedText>
              </InfoRow>
            ) : null}

            <RowDivider />
            <InfoRow icon="people-outline">
              <ThemedText style={s.infoValue}>
                {detail.counts.going} going
                {e.capacity !== null ? ` of ${e.capacity}` : ""}
                {" · "}
                {detail.counts.interested} interested
                {detail.counts.waitlisted > 0
                  ? ` · ${detail.counts.waitlisted} waitlisted`
                  : ""}
              </ThemedText>
              {e.capacity !== null && e.capacity > 0 && (
                <View style={s.capacityBlock}>
                  <View
                    style={[
                      s.capacityTrack,
                      { backgroundColor: theme.backgroundElement },
                    ]}
                  >
                    <View
                      style={[
                        s.capacityFill,
                        {
                          width: `${Math.round(capacityFill * 100)}%`,
                          backgroundColor: fewSpotsLeft
                            ? theme.warning
                            : theme.brand,
                        },
                      ]}
                    />
                  </View>
                  <ThemedText
                    style={s.capacityText}
                    themeColor="textSecondary"
                  >
                    {spotsLeft === 0 ? "Event full" : `${spotsLeft} spots left`}
                  </ThemedText>
                </View>
              )}
              {participantNames.length > 0 && (
                <ThemedText
                  style={s.infoSub}
                  themeColor="textSecondary"
                  numberOfLines={1}
                >
                  {participantNames.join(", ")}
                </ThemedText>
              )}
              {detail.counts.going +
                detail.counts.interested +
                detail.counts.waitlisted >
                0 && (
                <Pressable
                  onPress={() =>
                    router.push(`/(app)/events/participants/${e.id}` as never)
                  }
                  accessibilityRole="button"
                  accessibilityLabel="View all participants"
                  style={s.seeAllRow}
                >
                  <ThemedText style={s.seeAllText}>
                    View all participants
                  </ThemedText>
                  <Ionicons
                    name="chevron-forward"
                    size={14}
                    color={theme.brand}
                  />
                </Pressable>
              )}
            </InfoRow>
          </View>

          {/* Tickets — only when something is on sale for this event */}
          {myTicketCount > 0 && (
            <Pressable
              onPress={() => router.push("/(app)/events/tickets" as never)}
              accessibilityRole="button"
              accessibilityLabel="View your tickets"
              style={[s.banner, { backgroundColor: theme.successSurface }]}
            >
              <Ionicons name="ticket" size={18} color={theme.success} />
              <ThemedText
                style={[s.bannerTitle, s.flexOne, { color: theme.success }]}
              >
                {myTicketCount === 1
                  ? "You have 1 ticket for this event"
                  : `You have ${myTicketCount} tickets for this event`}
              </ThemedText>
              <Ionicons name="chevron-forward" size={18} color={theme.success} />
            </Pressable>
          )}
          {ticketed && (
            <View style={s.section}>
              <ThemedText style={s.sectionTitle}>Tickets</ThemedText>
              <View
                style={[
                  s.ticketList,
                  { borderColor: theme.border, backgroundColor: theme.backgroundElement },
                ]}
              >
                {ticketTypes.map((t, i) => {
                  const a = availability(t);
                  return (
                    <View
                      key={t.id}
                      style={[
                        s.ticketRow,
                        i > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: theme.border,
                        },
                      ]}
                    >
                      <View style={s.flexOne}>
                        <ThemedText style={s.ticketName}>{t.name}</ThemedText>
                        <ThemedText
                          style={[
                            s.ticketAvail,
                            {
                              color:
                                a.kind === "available"
                                  ? theme.textSecondary
                                  : theme.error,
                            },
                          ]}
                        >
                          {a.label}
                        </ThemedText>
                      </View>
                      <ThemedText style={s.ticketPrice}>
                        {formatPrice(t.priceAmount, t.currencyCode)}
                      </ThemedText>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {/* About */}
          <View style={s.section}>
            <ThemedText style={s.sectionTitle}>About this event</ThemedText>
            <ThemedText style={s.description}>{e.description}</ThemedText>
          </View>

          {/* RSVP */}
          {!rsvpBlocked && (
            <View style={s.section}>
              <ThemedText style={s.sectionTitle}>Are you going?</ThemedText>
              {actionError && (
                <ThemedText
                  style={[s.actionError, { color: theme.danger }]}
                >
                  {actionError}
                </ThemedText>
              )}
              <View
                style={[
                  s.segControl,
                  { backgroundColor: theme.backgroundElement },
                ]}
              >
                <RsvpBtn
                  active={detail.myRsvp === "GOING"}
                  busy={rsvpBusy}
                  label={detail.myRsvp === "GOING" ? "Going ✓" : "Going"}
                  onPress={() => void setRsvp("GOING")}
                />
                <RsvpBtn
                  active={detail.myRsvp === "INTERESTED"}
                  busy={rsvpBusy}
                  label={
                    detail.myRsvp === "INTERESTED"
                      ? "Interested ✓"
                      : "Interested"
                  }
                  onPress={() => void setRsvp("INTERESTED")}
                />
                <RsvpBtn
                  active={detail.myRsvp === "NOT_GOING"}
                  busy={rsvpBusy}
                  label="Not going"
                  onPress={() => void setRsvp("NOT_GOING")}
                />
              </View>
              {detail.myRsvp === "WAITLISTED" && (
                <ThemedText style={s.waitlistNote} themeColor="textSecondary">
                  You are on the waitlist — you’ll get a spot if one opens up.
                </ThemedText>
              )}
              {detail.myRsvp && detail.myRsvp !== "NOT_GOING" && (
                <Pressable
                  onPress={() => void removeRsvp()}
                  disabled={rsvpBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Remove RSVP"
                >
                  <ThemedText style={s.removeRsvp}>Remove my RSVP</ThemedText>
                </Pressable>
              )}
            </View>
          )}

          {/* Manager actions */}
          {detail.canManage && (
            <View style={s.section}>
              <ThemedText style={s.sectionTitle}>Manage event</ThemedText>
              <View style={s.manageRow}>
                <ManageBtn
                  label="Edit"
                  icon="create-outline"
                  onPress={() =>
                    router.push(`/(app)/events/edit/${e.id}` as never)
                  }
                />
                {!cancelled && (
                  <ManageBtn
                    label="Tickets"
                    icon="ticket-outline"
                    onPress={() =>
                      router.push(`/(app)/events/ticketing/${e.id}` as never)
                    }
                  />
                )}
                {!isDraft && !cancelled && (
                  <ManageBtn
                    label="Check in"
                    icon="qr-code-outline"
                    onPress={() =>
                      router.push(`/(app)/events/check-in/${e.id}` as never)
                    }
                  />
                )}
                {!isDraft && (
                  <ManageBtn
                    label="Sales"
                    icon="stats-chart-outline"
                    onPress={() =>
                      router.push(`/(app)/events/sales/${e.id}` as never)
                    }
                  />
                )}
                {isDraft && (
                  <ManageBtn
                    label="Publish"
                    icon="cloud-upload-outline"
                    onPress={() => void publish()}
                  />
                )}
                {!cancelled && !isDraft && (
                  <ManageBtn
                    label="Cancel"
                    icon="close-circle-outline"
                    onPress={cancelEvent}
                    danger
                  />
                )}
                {!started && (
                  <ManageBtn
                    label="Delete"
                    icon="trash-outline"
                    onPress={deleteEvent}
                    danger
                  />
                )}
              </View>
              {actionError && rsvpBlocked && (
                <ThemedText
                  style={[s.actionError, { color: theme.danger }]}
                >
                  {actionError}
                </ThemedText>
              )}
            </View>
          )}

          {/* Errors for non-manager actions (save, report, share, calendar)
              surface here — the RSVP box is hidden once RSVP is blocked. */}
          {!detail.canManage && rsvpBlocked && actionError && (
            <ThemedText style={[s.actionError, { color: theme.danger }]}>
              {actionError}
            </ThemedText>
          )}

          {/* Report */}
          {!detail.canManage && (
            <Pressable
              onPress={report}
              style={s.reportBtn}
              accessibilityRole="button"
              accessibilityLabel="Report event"
            >
              <Ionicons
                name="flag-outline"
                size={14}
                color={theme.textSecondary}
              />
              <ThemedText style={s.reportText} themeColor="textSecondary">
                Report this event
              </ThemedText>
            </Pressable>
          )}
        </View>
      </ScrollView>

      {/* Sticky ticket bar */}
      {ticketed && (
        <View
          style={[
            s.ticketBar,
            {
              backgroundColor: theme.background,
              borderTopColor: theme.border,
              paddingBottom: Math.max(insets.bottom, Spacing.three),
            },
          ]}
        >
          <View style={s.flexOne}>
            <ThemedText style={s.ticketBarPrice} numberOfLines={1}>
              {priceText}
            </ThemedText>
            <ThemedText
              style={s.ticketBarSub}
              themeColor="textSecondary"
              numberOfLines={1}
            >
              {cancelled
                ? "Event cancelled"
                : isDraft
                  ? "Publish the event to sell tickets"
                  : soldOut
                    ? "Sold out"
                    : formatEventDate(e.startsAt, e.timezone)}
            </ThemedText>
          </View>
          <Pressable
            onPress={() => void openTicketFlow()}
            disabled={!canBuy || resumeBusy}
            accessibilityRole="button"
            accessibilityLabel="Get tickets"
            accessibilityState={{ disabled: !canBuy, busy: resumeBusy }}
            style={({ pressed }) => [
              s.ticketBarBtn,
              {
                backgroundColor: canBuy ? theme.primary : theme.backgroundSelected,
                opacity: pressed ? 0.9 : 1,
              },
            ]}
          >
            {resumeBusy ? (
              <ActivityIndicator size="small" color={theme.textOnBrand} />
            ) : (
              <ThemedText
                style={[
                  s.ticketBarBtnText,
                  { color: canBuy ? theme.textOnBrand : theme.textSecondary },
                ]}
              >
                {soldOut ? "Sold out" : "Get tickets"}
              </ThemedText>
            )}
          </Pressable>
        </View>
      )}
      <AppAlert {...alertProps} />

      {pickerOpen && (
        <TicketPickerSheet
          visible
          eventId={e.id}
          types={ticketTypes}
          ticketApi={ticketApi}
          onClose={() => setPickerOpen(false)}
          onReserved={onReserved}
          onRefreshTypes={refreshTicketTypes}
        />
      )}

      {/* Floating nav over the hero */}
      <View
        style={[s.floatingHeader, { top: insets.top + Spacing.two }]}
        pointerEvents="box-none"
      >
        <Pressable
          onPress={safeBack}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={s.navBtn}
        >
          <Ionicons name="chevron-back" size={22} color={theme.staticWhite} />
        </Pressable>
        <View style={s.navActions}>
          {!isDraft && (
            <Pressable
              onPress={() => void share()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Share event"
              style={s.navBtn}
            >
              <Ionicons
                name="share-social-outline"
                size={19}
                color={theme.staticWhite}
              />
            </Pressable>
          )}
          <Pressable
            onPress={() => void toggleSave()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={
              detail.saved ? "Remove from saved events" : "Save event"
            }
            style={s.navBtn}
          >
            <Ionicons
              name={detail.saved ? "heart" : "heart-outline"}
              size={19}
              color={detail.saved ? theme.brand : theme.staticWhite}
            />
          </Pressable>
        </View>
      </View>
    </ThemedView>
  );
}

function InfoRow({
  icon,
  children,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  children: React.ReactNode;
}) {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  return (
    <View style={s.infoRow}>
      <Ionicons
        name={icon}
        size={20}
        color={theme.textSecondary}
        style={s.infoIcon}
      />
      <View style={s.infoBody}>{children}</View>
    </View>
  );
}

/** Raised card that straddles the cover's bottom edge — the "NOV 20" tile. */
function DateBadge({ day, month }: { day: string; month: string }) {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  return (
    <View
      style={[
        s.dateBadge,
        { backgroundColor: theme.background, borderColor: theme.border },
      ]}
    >
      <ThemedText style={[s.dateBadgeDay, { color: theme.primary }]}>
        {day}
      </ThemedText>
      <ThemedText style={[s.dateBadgeMonth, { color: theme.primary }]}>
        {month}
      </ThemedText>
    </View>
  );
}

function RowDivider() {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  return <View style={[s.rowDivider, { backgroundColor: theme.border }]} />;
}

function RsvpBtn({
  label,
  active,
  busy,
  onPress,
}: {
  label: string;
  active: boolean;
  busy: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const s = useThemedStyles(createS);
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled: busy }}
      style={[
        s.segBtn,
        active && { backgroundColor: theme.brand },
        busy && { opacity: 0.6 },
      ]}
    >
      <ThemedText
        style={[s.segBtnText, active && { color: theme.textOnBrand }]}
      >
        {busy ? "…" : label}
      </ThemedText>
    </Pressable>
  );
}

function ManageBtn({
  label,
  icon,
  onPress,
  danger,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  onPress: () => void;
  danger?: boolean;
}) {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[
        s.manageBtn,
        {
          backgroundColor: danger
            ? theme.dangerSubtle
            : theme.backgroundElement,
        },
      ]}
    >
      <Ionicons
        name={icon}
        size={15}
        color={danger ? theme.danger : theme.text}
      />
      <ThemedText
        style={[s.manageBtnText, danger && { color: theme.danger }]}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

const createS = (theme: ThemeTokens) => StyleSheet.create({
  flexOne: { flex: 1 },
  ticketList: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
  },
  ticketRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
  },
  ticketName: { fontSize: 15, fontWeight: "800", lineHeight: 20 },
  ticketAvail: { fontSize: 13, fontWeight: "600", lineHeight: 18 },
  ticketPrice: { fontSize: 16, fontWeight: "800" },
  ticketBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  ticketBarPrice: { fontSize: 18, fontWeight: "800", lineHeight: 23 },
  ticketBarSub: { fontSize: 13, lineHeight: 18 },
  ticketBarBtn: {
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.four,
    paddingVertical: 14,
  },
  ticketBarBtnText: { fontSize: 16, fontWeight: "800" },
  root: { flex: 1 },
  scroll: { flex: 1 },
  floatingHeader: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.three,
  },
  navActions: { flexDirection: "row", gap: Spacing.two },
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: blackAlpha(0.45),
  },
  coverWrap: { position: "relative" },
  cover: { width: "100%", aspectRatio: 4 / 3 },
  coverScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 110,
  },
  urgencyBadge: {
    position: "absolute",
    right: Spacing.two,
    bottom: Spacing.two,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: BorderRadius.sm,
    backgroundColor: theme.successSubtle,
    paddingHorizontal: Spacing.two,
    paddingVertical: 4,
  },
  urgencyText: {
    color: theme.success,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  scopeBadge: {
    position: "absolute",
    right: Spacing.two,
    bottom: Spacing.two,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: BorderRadius.sm,
    backgroundColor: blackAlpha(0.72),
    paddingHorizontal: Spacing.two,
    paddingVertical: 4,
  },
  scopeBadgeText: {
    color: theme.textOnBrand,
    fontSize: 10,
    fontWeight: "700",
  },
  dateBadge: {
    position: "absolute",
    left: 20,
    bottom: -22,
    width: 54,
    paddingVertical: 8,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    shadowColor: theme.staticBlack,
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  dateBadgeDay: { fontSize: 17, fontWeight: "800", lineHeight: 19 },
  dateBadgeMonth: {
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.6,
    lineHeight: 11,
  },
  content: { paddingHorizontal: 20, paddingTop: 38, gap: Spacing.four },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
  },
  bannerText: { flex: 1 },
  bannerTitle: { fontSize: 14, fontWeight: "700" },
  bannerBody: { fontSize: 13, marginTop: 2 },
  titleBlock: { gap: 12 },
  title: {
    fontSize: 24,
    fontWeight: "800",
    lineHeight: 30,
    letterSpacing: -0.3,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  chipText: { fontSize: 12, fontWeight: "700" },
  hostRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
  },
  hostAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  hostInitial: { fontSize: 15, fontWeight: "800" },
  hostBody: { flex: 1, gap: 1 },
  hostLabel: { fontSize: 12 },
  hostName: { fontSize: 15, fontWeight: "700" },
  infoRow: {
    flexDirection: "row",
    gap: Spacing.three,
    alignItems: "flex-start",
    paddingVertical: Spacing.two,
  },
  infoIcon: { width: 24, marginTop: 3, textAlign: "center" },
  infoBody: { flex: 1 },
  infoValue: { fontSize: 15, lineHeight: 21 },
  infoSub: { fontSize: 13, marginTop: 2 },
  calendarPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    marginTop: 8,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  calendarPillText: {
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.1,
  },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  link: { fontSize: 15, color: theme.brand, flexShrink: 1 },
  rowDivider: { height: StyleSheet.hairlineWidth, marginLeft: 40 },
  capacityBlock: { marginTop: Spacing.two, gap: 6 },
  capacityTrack: { height: 6, borderRadius: 3, overflow: "hidden" },
  capacityFill: { height: 6, borderRadius: 3 },
  capacityText: { fontSize: 12, fontWeight: "600" },
  seeAllRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginTop: Spacing.two,
  },
  seeAllText: {
    fontSize: 13,
    fontWeight: "600",
    color: theme.brand,
  },
  section: { gap: Spacing.three },
  sectionTitle: { fontSize: 16, fontWeight: "700" },
  description: { fontSize: 15, lineHeight: 22 },
  segControl: {
    flexDirection: "row",
    borderRadius: BorderRadius.full,
    padding: 4,
  },
  segBtn: {
    flex: 1,
    borderRadius: BorderRadius.full,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  segBtnText: { fontSize: 14, fontWeight: "700" },
  waitlistNote: { fontSize: 13 },
  removeRsvp: {
    fontSize: 13,
    color: theme.brand,
    fontWeight: "600",
    textAlign: "center",
    paddingVertical: Spacing.one,
  },
  actionError: { fontSize: 13 },
  manageRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  manageBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.md,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  manageBtnText: { fontSize: 13, fontWeight: "700" },
  reportBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: Spacing.two,
    justifyContent: "center",
  },
  reportText: { fontSize: 13 },
});
