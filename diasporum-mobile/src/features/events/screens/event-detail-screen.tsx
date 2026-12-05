/**
 * EventDetailScreen (Figma "Events — Detail & tickets"): hero, facts,
 * organiser, then tickets with inline steppers and a checkout bar, or RSVP for
 * events without tickets. About, attendance, manager actions and report follow.
 * The bar's total is priced by the server; an unfinished checkout is resumed
 * rather than duplicated.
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
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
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
import { type ThemeTokens } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import type { EventDetail, RsvpStatus } from "../types/event-types";
import { deviceTimezone, formatEventDate, formatEventRange } from "../utils/event-time";
import {
  addEventToCalendar,
  hasCalendarEntry,
} from "../utils/event-calendar";
import { EventCover } from "../components/event-cover";
import { effectiveSelection, TicketRows, type TicketSelection } from "../components/ticket-rows";
import { useTicketQuote } from "../hooks/use-ticket-quote";
import { useTicketApi } from "../hooks/use-ticket-api";
import type { CheckoutResume, Reservation, TicketType } from "../types/ticket-types";
import {
  allUnavailable,
  buyablePriceSummary,
  formatPrice,
  refundLine,
  unavailableLabel,
} from "../utils/ticket-order-state";
import { friendlyTicketMessage, ticketErrorCode } from "../utils/ticket-errors";
import { createSocialApi } from "@/features/profile/services/social-api";
import { Avatar } from "@/shared/components/social/avatar";
import { TextStyles } from "@/shared/theme/text-styles";

// Must stay within the moderation module's accepted reason set
// (ModerationService.REASONS) or the backend rejects with INVALID_REPORT_REASON.
const REPORT_REASONS = [
  "SPAM",
  "SCAM",
  "HARASSMENT",
  "MISINFORMATION",
  "OTHER",
] as const;

const HERO_HEIGHT = 200;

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
  const [selection, setSelection] = useState<TicketSelection | null>(null);
  const [resume, setResume] = useState<CheckoutResume | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [followOverride, setFollowOverride] = useState<boolean | null>(null);
  // Once the hero has scrolled away the floating buttons get a solid bar.
  const [pastHero, setPastHero] = useState(false);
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
      ticketApi
        .ticketTypes(id)
        .then(async (types) => ({
          items: types.items,
          resume: types.items.length
            ? await ticketApi.resumeCheckout(id).catch(() => null)
            : null,
        }))
        .catch(() => ({ items: [] as TicketType[], resume: null })),
      ticketApi.myTickets({ eventId: id }).catch(() => null),
    ])
      .then(([d, participants, types, mine]) => {
        setDetail(d);
        setTicketTypes(types.items);
        setResume(types.resume);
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

  // Coming back from checkout changes stock and any held tickets.
  const ticketed = ticketTypes.length > 0;
  const ticketedRef = useRef(false);
  useEffect(() => {
    ticketedRef.current = ticketed;
  }, [ticketed]);
  useFocusEffect(
    useCallback(() => {
      if (!ticketedRef.current) return;
      refreshTicketTypes();
      void ticketApi
        .resumeCheckout(id)
        .then(setResume)
        .catch(() => setResume(null));
    }, [ticketApi, id, refreshTicketTypes]),
  );

  const chosen = effectiveSelection(ticketTypes, selection);
  const quoted = useTicketQuote(ticketApi, id, chosen?.type.id ?? null, chosen?.quantity ?? 0);

  const openCheckout = useCallback(
    (reservation: Reservation, orderId: string | null) => {
      const params = new URLSearchParams({
        eventId: reservation.eventId,
        expiresAt: reservation.expiresAt,
        ticketTypeId: reservation.ticketTypeId,
        quantity: String(reservation.quantity),
      });
      if (orderId) params.set("orderId", orderId);
      router.push(
        `/(app)/events/checkout/${reservation.id}?${params.toString()}` as never,
      );
    },
    [router],
  );

  // An unpaid order, or a hold matching the selection (or no selection), is
  // resumed; otherwise the new selection is reserved.
  const checkout = async () => {
    if (checkoutBusy) return;
    setCheckoutBusy(true);
    setTicketError(null);
    try {
      const open = await ticketApi.resumeCheckout(id).catch(() => null);
      const held = open?.reservation;
      if (
        held &&
        (open.orderId ||
          !chosen ||
          (held.ticketTypeId === chosen.type.id && held.quantity === chosen.quantity))
      ) {
        openCheckout(held, open.orderId);
        return;
      }
      if (!chosen) {
        setResume(null);
        return;
      }
      openCheckout(
        await ticketApi.reserve(id, {
          ticketTypeId: chosen.type.id,
          quantity: chosen.quantity,
        }),
        null,
      );
    } catch (e) {
      setTicketError(friendlyTicketMessage(e, "Couldn't hold those tickets. Please try again."));
      const code = ticketErrorCode(e);
      if (code === "TICKETS_SOLD_OUT" || code === "TICKET_SALES_CLOSED") refreshTicketTypes();
    } finally {
      setCheckoutBusy(false);
    }
  };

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

  const toggleFollow = async (organizerId: string, following: boolean) => {
    const social = createSocialApi(apiClient);
    setFollowOverride(!following);
    try {
      await (following ? social.unfollow(organizerId) : social.follow(organizerId));
    } catch {
      setFollowOverride(following);
      setActionError("Could not update who you follow.");
    }
  };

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
  const organizerName = detail.businessAccountName
    ? detail.businessAccountName
    : detail.organizer
      ? (detail.organizer.displayName ?? `@${detail.organizer.username}`)
      : "Diasporum member";
  const published = detail.organizerStats?.publishedEvents ?? 0;
  const followed = followOverride ?? detail.organizerStats?.followed ?? null;
  const spotsLeft =
    e.capacity !== null ? Math.max(e.capacity - detail.counts.going, 0) : null;
  const capacityFill =
    e.capacity !== null && e.capacity > 0
      ? Math.min(detail.counts.going / e.capacity, 1)
      : 0;
  const priceText = buyablePriceSummary(ticketTypes) ?? "";
  const soldOut = ticketed && allUnavailable(ticketTypes);
  const idleLine = soldOut ? unavailableLabel(ticketTypes) : "Choose your tickets";
  const navFill = pastHero ? "transparent" : theme.mediaScrim;
  const navInk = pastHero ? theme.text : theme.staticWhite;
  const sellable = ticketed && !cancelled && !isDraft;
  const resumable = resume?.reservation ?? null;
  const canCheckout = sellable && (chosen !== null || resumable !== null);
  const checkoutLabel = !chosen && resumable ? "Resume checkout" : "Checkout";
  // Same urgency rule as the list card: nearly full or already waitlisting.
  const fewSpotsLeft =
    !cancelled &&
    !isDraft &&
    e.capacity !== null &&
    e.capacity > 0 &&
    (detail.counts.waitlisted > 0 || detail.counts.going / e.capacity >= 0.8);
  const urgency =
    detail.tickets?.fewLeft && !soldOut
      ? "Selling fast"
      : fewSpotsLeft
        ? "Few spots left"
        : null;
  const host =
    e.visibilityScope === "COUNTRY" ? "Country-wide" : (detail.communityName ?? "Community");

  const plural = (n: number) => (n === 1 ? "1 ticket" : `${n} tickets`);
  let bar = { top: priceText, bottom: idleLine };
  if (cancelled) bar = { top: priceText, bottom: "Event cancelled" };
  else if (isDraft) bar = { top: priceText, bottom: "Publish the event to sell tickets" };
  else if (chosen && quoted.quote) {
    bar = {
      top: formatPrice(quoted.quote.totalAmount, quoted.quote.currencyCode),
      bottom: `${plural(chosen.quantity)} · fees included`,
    };
  } else if (chosen && quoted.failed) {
    bar = {
      top: `${formatPrice(chosen.type.priceAmount, chosen.type.currencyCode)} each`,
      bottom: "Total shown at checkout",
    };
  } else if (chosen) bar = { top: "…", bottom: plural(chosen.quantity) };
  else if (resumable) {
    bar = { top: "Checkout open", bottom: `${plural(resumable.quantity)} held for you` };
  }

  const urgencyPill = (
    <View style={[s.badge, { backgroundColor: theme.warningSubtle }]}>
      <ThemedText style={[TextStyles.tabLabel, { color: theme.warning }]}>{urgency}</ThemedText>
    </View>
  );

  const rsvpSection = !rsvpBlocked ? (
    <View style={s.section}>
      <ThemedText style={s.overline} themeColor="textSecondary">ARE YOU GOING?</ThemedText>
      <View style={[s.segControl, { backgroundColor: theme.backgroundElement }]}>
        <RsvpBtn
          active={detail.myRsvp === "GOING"}
          busy={rsvpBusy}
          label={detail.myRsvp === "GOING" ? "Going ✓" : "Going"}
          onPress={() => void setRsvp("GOING")}
        />
        <RsvpBtn
          active={detail.myRsvp === "INTERESTED"}
          busy={rsvpBusy}
          label={detail.myRsvp === "INTERESTED" ? "Interested ✓" : "Interested"}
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
  ) : null;

  return (
    <ThemedView style={s.root}>
      <StatusBar style="auto" />
      <View style={{ height: insets.top }} />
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
        onScroll={(event) => setPastHero(event.nativeEvent.contentOffset.y > HERO_HEIGHT - 52)}
        scrollEventThrottle={32}
        contentContainerStyle={{
          paddingBottom: Spacing.four + (ticketed ? 0 : insets.bottom),
        }}
      >
        <EventCover eventId={e.id} coverMediaId={e.coverMediaId} style={s.cover} />

        <View style={s.content}>
          {/* Status banners */}
          {cancelled && (
            <View style={[s.banner, { backgroundColor: theme.dangerSubtle }]}>
              <Ionicons name="alert-circle" size={18} color={theme.danger} />
              <View style={s.flexOne}>
                <ThemedText style={[s.bannerTitle, { color: theme.danger }]}>Cancelled</ThemedText>
                {e.cancelReason ? (
                  <ThemedText style={[s.bannerBody, { color: theme.danger }]}>{e.cancelReason}</ThemedText>
                ) : null}
              </View>
            </View>
          )}
          {isDraft && !cancelled && (
            <View style={[s.banner, { backgroundColor: theme.warningSubtle }]}>
              <Ionicons name="eye-off-outline" size={18} color={theme.warning} />
              <ThemedText style={[s.bannerTitle, s.flexOne, { color: theme.warning }]}>
                Draft — only you can see this event
              </ThemedText>
            </View>
          )}
          {started && !cancelled && !isDraft && (
            <View style={[s.banner, { backgroundColor: theme.backgroundElement }]}>
              <Ionicons name="time-outline" size={18} color={theme.textSecondary} />
              <ThemedText style={[s.bannerTitle, s.flexOne, { color: theme.textSecondary }]}>
                This event has started — RSVPs are closed
              </ThemedText>
            </View>
          )}

          <View style={s.eyebrow}>
            {detail.category && (
              <View style={[s.badge, { backgroundColor: theme.categoryEventsSubtle }]}>
                <Ionicons name="calendar-outline" size={12} color={theme.categoryEvents} />
                <ThemedText style={[TextStyles.tabLabel, { color: theme.categoryEvents }]}>
                  {detail.category.displayName}
                </ThemedText>
              </View>
            )}
            <ThemedText style={[TextStyles.caption, s.flexShrink]} themeColor="textSecondary" numberOfLines={1}>
              {host}
            </ThemedText>
            {urgency && !ticketed ? urgencyPill : null}
          </View>

          <ThemedText style={TextStyles.largeTitle} accessibilityRole="header">{e.title}</ThemedText>

          <View style={s.facts}>
            <InfoRow icon="calendar-outline">
              <ThemedText style={TextStyles.secondary}>
                {formatEventRange(e.startsAt, e.endsAt, e.timezone)}
              </ThemedText>
              {e.timezone !== deviceTimezone() ? (
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                  {e.timezone}
                </ThemedText>
              ) : null}
              {!isDraft && (
                <Pressable
                  onPress={() => void addToCalendar()}
                  accessibilityRole="button"
                  accessibilityLabel={calAdded ? "Already added to calendar" : "Add to calendar"}
                  hitSlop={8}
                >
                  <ThemedText style={[TextStyles.labelSmall, { color: calAdded ? theme.success : theme.brand }]}>
                    {calAdded ? "Added to calendar" : "Add to calendar"}
                  </ThemedText>
                </Pressable>
              )}
            </InfoRow>
            {isOnline && e.externalUrl ? (
              <InfoRow icon="link-outline">
                <Pressable onPress={() => void openLink(e.externalUrl as string)} style={s.linkRow}>
                  <ThemedText style={[TextStyles.secondary, s.link]} numberOfLines={1}>
                    {e.externalUrl}
                  </ThemedText>
                  <Ionicons name="open-outline" size={14} color={theme.brand} />
                </Pressable>
              </InfoRow>
            ) : e.locationName ? (
              <InfoRow icon="location-outline">
                <ThemedText style={TextStyles.secondary}>{e.locationName}</ThemedText>
              </InfoRow>
            ) : null}
            {ticketed ? (
              <InfoRow icon="ticket-outline">
                <ThemedText style={TextStyles.secondary}>
                  {detail.tickets ? `${refundLine(detail.tickets, e.timezone, now)} · ` : ""}E-tickets with QR
                </ThemedText>
              </InfoRow>
            ) : null}
          </View>

          {/* Organiser */}
          <View style={[s.organiser, { backgroundColor: theme.surface }]}>
            <Avatar
              name={organizerName}
              mediaId={detail.businessAccountName ? null : detail.organizer?.avatarMediaId}
              userId={detail.businessAccountName ? null : detail.organizer?.id}
              size={40}
              shape={detail.businessAccountName ? "rounded" : "circle"}
            />
            <View style={s.flexOne}>
              <ThemedText style={TextStyles.name} numberOfLines={1}>{organizerName}</ThemedText>
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                {published > 0 ? `Organiser · ${published === 1 ? "1 event" : `${published} events`}` : "Organiser"}
              </ThemedText>
            </View>
            {followed !== null && detail.organizer ? (
              <Pressable
                onPress={() => void toggleFollow(detail.organizer!.id, followed)}
                accessibilityRole="button"
                accessibilityLabel={followed ? `Unfollow ${organizerName}` : `Follow ${organizerName}`}
                style={[s.follow, { backgroundColor: theme.surfaceRaised, borderColor: theme.borderDefault }]}
              >
                <ThemedText style={TextStyles.buttonSmall}>{followed ? "Following" : "Follow"}</ThemedText>
              </Pressable>
            ) : null}
          </View>

          {myTicketCount > 0 && (
            <Pressable
              onPress={() => router.push("/(app)/events/tickets" as never)}
              accessibilityRole="button"
              accessibilityLabel="View your tickets"
              style={[s.banner, { backgroundColor: theme.successSurface }]}
            >
              <Ionicons name="ticket" size={18} color={theme.success} />
              <ThemedText style={[s.bannerTitle, s.flexOne, { color: theme.success }]}>
                {myTicketCount === 1
                  ? "You have 1 ticket for this event"
                  : `You have ${myTicketCount} tickets for this event`}
              </ThemedText>
              <Ionicons name="chevron-forward" size={18} color={theme.success} />
            </Pressable>
          )}

          {ticketed ? (
            <View style={s.section}>
              <View style={s.ticketsHeading}>
                <ThemedText style={s.overline} themeColor="textSecondary">TICKETS</ThemedText>
                {urgency ? urgencyPill : null}
              </View>
              <TicketRows
                types={ticketTypes}
                selection={selection}
                onChange={(next) => {
                  setSelection(next);
                  setTicketError(null);
                }}
                disabled={!sellable}
              />
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                {ticketTypes.length > 1 ? "One ticket type per order. " : ""}Add a promo code at checkout.
              </ThemedText>
            </View>
          ) : (
            rsvpSection
          )}

          <View style={s.section}>
            <ThemedText style={s.overline} themeColor="textSecondary">ABOUT</ThemedText>
            <ThemedText style={TextStyles.body}>{e.description}</ThemedText>
          </View>

          <View style={s.section}>
            <ThemedText style={s.overline} themeColor="textSecondary">WHO’S ATTENDING</ThemedText>
            <ThemedText style={TextStyles.secondary}>
              {detail.counts.attending} attending
              {e.capacity !== null && !ticketed ? ` of ${e.capacity}` : ""}
              {" · "}
              {detail.counts.interested} interested
              {detail.counts.waitlisted > 0 ? ` · ${detail.counts.waitlisted} waitlisted` : ""}
            </ThemedText>
            {/* Capacity limits RSVPs; ticketed events are limited by ticket stock. */}
            {e.capacity !== null && e.capacity > 0 && !ticketed && (
              <View style={s.capacityBlock}>
                <View style={[s.capacityTrack, { backgroundColor: theme.backgroundElement }]}>
                  <View
                    style={[
                      s.capacityFill,
                      {
                        width: `${Math.round(capacityFill * 100)}%`,
                        backgroundColor: fewSpotsLeft ? theme.warning : theme.brand,
                      },
                    ]}
                  />
                </View>
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                  {spotsLeft === 0 ? "Event full" : `${spotsLeft} spots left`}
                </ThemedText>
              </View>
            )}
            {participantNames.length > 0 && (
              <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
                {participantNames.join(", ")}
              </ThemedText>
            )}
            {/* The list holds RSVPs only; ticket holders are not named. */}
            {detail.counts.going + detail.counts.interested + detail.counts.waitlisted > 0 && (
              <Pressable
                onPress={() => router.push(`/(app)/events/participants/${e.id}` as never)}
                accessibilityRole="button"
                accessibilityLabel="View all participants"
                style={s.seeAllRow}
              >
                <ThemedText style={[TextStyles.labelSmall, s.link]}>View all participants</ThemedText>
                <Ionicons name="chevron-forward" size={14} color={theme.brand} />
              </Pressable>
            )}
          </View>

          {ticketed ? rsvpSection : null}

          {actionError ? (
            <ThemedText accessibilityRole="alert" style={[TextStyles.caption, { color: theme.danger }]}>
              {actionError}
            </ThemedText>
          ) : null}

          {/* Manager actions */}
          {detail.canManage && (
            <View style={s.section}>
              <ThemedText style={s.overline} themeColor="textSecondary">MANAGE EVENT</ThemedText>
              <View style={s.manageRow}>
                <ManageBtn
                  label="Edit"
                  icon="create-outline"
                  onPress={() => router.push(`/(app)/events/edit/${e.id}` as never)}
                />
                {!cancelled && (
                  <ManageBtn
                    label="Tickets"
                    icon="ticket-outline"
                    onPress={() => router.push(`/(app)/events/ticketing/${e.id}` as never)}
                  />
                )}
                {!isDraft && !cancelled && (
                  <ManageBtn
                    label="Check in"
                    icon="qr-code-outline"
                    onPress={() => router.push(`/(app)/events/check-in/${e.id}` as never)}
                  />
                )}
                {!isDraft && (
                  <ManageBtn
                    label="Sales"
                    icon="stats-chart-outline"
                    onPress={() => router.push(`/(app)/events/sales/${e.id}` as never)}
                  />
                )}
                {isDraft && (
                  <ManageBtn label="Publish" icon="cloud-upload-outline" onPress={() => void publish()} />
                )}
                {!cancelled && !isDraft && (
                  <ManageBtn label="Cancel" icon="close-circle-outline" onPress={cancelEvent} danger />
                )}
                {!started && (
                  <ManageBtn label="Delete" icon="trash-outline" onPress={deleteEvent} danger />
                )}
              </View>
            </View>
          )}

          {/* Report */}
          {!detail.canManage && (
            <Pressable
              onPress={report}
              style={s.reportBtn}
              accessibilityRole="button"
              accessibilityLabel="Report event"
            >
              <Ionicons name="flag-outline" size={14} color={theme.textSecondary} />
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                Report this event
              </ThemedText>
            </Pressable>
          )}
        </View>
      </ScrollView>

      {/* Checkout bar */}
      {ticketed && (
        <View
          style={[
            s.ticketBar,
            {
              backgroundColor: theme.background,
              borderTopColor: theme.borderSubtle,
              paddingBottom: Math.max(insets.bottom, Spacing.two),
            },
          ]}
        >
          {ticketError ? (
            <ThemedText accessibilityRole="alert" style={[TextStyles.caption, { color: theme.danger }]}>
              {ticketError}
            </ThemedText>
          ) : null}
          <View style={s.ticketBarRow}>
            <View style={s.ticketBarTotal}>
              <ThemedText style={TextStyles.headline} numberOfLines={1}>{bar.top}</ThemedText>
              <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
                {bar.bottom}
              </ThemedText>
            </View>
            <Pressable
              onPress={() => void checkout()}
              disabled={!canCheckout || checkoutBusy}
              accessibilityRole="button"
              accessibilityLabel={checkoutLabel}
              accessibilityState={{ disabled: !canCheckout, busy: checkoutBusy }}
              style={({ pressed }) => [
                s.ticketBarBtn,
                {
                  backgroundColor: canCheckout ? theme.brand : theme.selected,
                  opacity: pressed ? 0.9 : 1,
                },
              ]}
            >
              {checkoutBusy ? (
                <ActivityIndicator size="small" color={theme.textOnBrand} />
              ) : (
                <ThemedText
                  style={[TextStyles.button, { color: canCheckout ? theme.textOnBrand : theme.textSecondary }]}
                >
                  {checkoutLabel}
                </ThemedText>
              )}
            </Pressable>
          </View>
        </View>
      )}
      <AppAlert {...alertProps} />

      {/* Floating nav over the hero */}
      <View
        style={[
          s.floatingHeader,
          { top: insets.top },
          pastHero && { backgroundColor: theme.background, borderBottomColor: theme.borderSubtle, borderBottomWidth: 1 },
        ]}
        pointerEvents="box-none"
      >
        <Pressable
          onPress={safeBack}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={[s.navBtn, { backgroundColor: navFill }]}
        >
          <Ionicons name="chevron-back" size={22} color={navInk} />
        </Pressable>
        <View style={s.navActions}>
          {!isDraft && (
            <Pressable
              onPress={() => void share()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Share event"
              style={[s.navBtn, { backgroundColor: navFill }]}
            >
              <Ionicons name="paper-plane-outline" size={22} color={navInk} />
            </Pressable>
          )}
          <Pressable
            onPress={() => void toggleSave()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={detail.saved ? "Remove from saved events" : "Save event"}
            style={[s.navBtn, { backgroundColor: navFill }]}
          >
            <Ionicons name={detail.saved ? "heart" : "heart-outline"} size={22} color={navInk} />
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
      <Ionicons name={icon} size={18} color={theme.text} style={s.infoIcon} />
      <View style={s.infoBody}>{children}</View>
    </View>
  );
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
  root: { flex: 1 },
  scroll: { flex: 1 },
  flexOne: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  cover: { width: "100%", height: HERO_HEIGHT, aspectRatio: undefined, borderRadius: 0 },
  content: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three, gap: 12 },
  floatingHeader: {
    position: "absolute",
    left: 0,
    right: 0,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    zIndex: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  navActions: { flexDirection: "row", gap: Spacing.two },
  navBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
  },
  bannerTitle: { ...TextStyles.labelSmall },
  bannerBody: { ...TextStyles.caption, marginTop: 2 },
  eyebrow: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  facts: { gap: Spacing.two },
  infoRow: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  infoIcon: { marginTop: 1 },
  infoBody: { flex: 1, gap: 2 },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  link: { color: theme.brand, flexShrink: 1 },
  organiser: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: BorderRadius.md,
  },
  follow: {
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 14,
    minHeight: 36,
    justifyContent: "center",
  },
  overline: { ...TextStyles.overline },
  ticketsHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  section: { gap: Spacing.two },
  capacityBlock: { gap: 6 },
  capacityTrack: { height: 6, borderRadius: 3, overflow: "hidden" },
  capacityFill: { height: 6, borderRadius: 3 },
  seeAllRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  segControl: { flexDirection: "row", borderRadius: BorderRadius.full, padding: 4 },
  segBtn: {
    flex: 1,
    borderRadius: BorderRadius.full,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  segBtnText: { ...TextStyles.labelSmall },
  waitlistNote: { ...TextStyles.caption },
  removeRsvp: {
    ...TextStyles.labelSmall,
    color: theme.brand,
    textAlign: "center",
    paddingVertical: Spacing.one,
  },
  manageRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  manageBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.md,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  manageBtnText: { ...TextStyles.labelSmall },
  reportBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: Spacing.two,
  },
  ticketBar: {
    borderTopWidth: 1,
    paddingTop: 12,
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
  },
  ticketBarRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  ticketBarTotal: { flexShrink: 1, gap: 2, maxWidth: "50%" },
  ticketBarBtn: {
    flex: 1,
    minHeight: 52,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.three,
  },
});
