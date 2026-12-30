/**
 * EventDetailScreen (concept "29 · Event detail"): an inset hero carrying back,
 * share and save, then the date badge with the title and host, a facts card
 * (when, where, tickets), who is attending, tickets with inline steppers or the
 * RSVP choice, About, the organiser, manager actions and report. One sticky bar
 * at the bottom always carries the main action for the event's current state:
 * Get tickets / Checkout / Resume checkout (ticketed), Going / Join waitlist /
 * You're going (RSVP), or a plain note when the event is over, cancelled or a
 * draft. The bar's ticket total is priced by the server; an unfinished
 * checkout is resumed rather than duplicated.
 * Route: /(app)/events/[id]
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { safeBack } from "@/core/navigation/safe-back";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Card } from "@/shared/components/concept-kit";
import { AppAlert, useAppAlert } from "@/shared/components/app-alert";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { createEventApi } from "../services/event-api";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { type ThemeTokens } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import type { EventDetail, ProfileSummaryLite, RsvpStatus } from "../types/event-types";
import { deviceTimezone, eventDayBadge, formatEventDate, formatEventRange } from "../utils/event-time";
import {
  addEventToCalendar,
  hasCalendarEntry,
} from "../utils/event-calendar";
import { mapsUrl, mapsWebUrl, safeWebUrl, shortUrl } from "../utils/event-links";
import { rsvpBarState } from "../utils/event-detail-state";
import { EventCover } from "../components/event-cover";
import { effectiveSelection, TicketRows, type TicketSelection } from "../components/ticket-rows";
import { ReasonSheet, type ReasonPrompt } from "../components/reason-sheet";
import {
  ActionBar,
  AttendeeStack,
  BarButton,
  BarText,
  DateBadge,
  EventDetailSkeleton,
  FactRow,
  HERO_HEIGHT,
  ManageBtn,
} from "../components/event-detail-parts";
import { ReportSheet } from "@/shared/components/report-sheet";
import { useTicketQuote } from "../hooks/use-ticket-quote";
import { useTicketApi } from "../hooks/use-ticket-api";
import type { CheckoutResume, Reservation, TicketType } from "../types/ticket-types";
import {
  allUnavailable,
  buyablePriceSummary,
  eventPhase,
  feeIncludedLine,
  formatPrice,
  refundLine,
  salesOpenLabel,
  unavailableLabel,
} from "../utils/ticket-order-state";
import { friendlyTicketMessage, ticketErrorCode } from "../utils/ticket-errors";
import { createSocialApi } from "@/features/profile/services/social-api";
import { Avatar } from "@/shared/components/social/avatar";
import { TextStyles } from "@/shared/theme/text-styles";
import { eventShareUrl } from "@/core/linking/share-links";

/** About text longer than this is folded behind "Read more". */
const ABOUT_FOLD = 320;

export default function EventDetailScreen() {
  const s = useThemedStyles(createS);
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const { apiClient } = useSession();
  const eventApi = React.useMemo(() => createEventApi(apiClient), [apiClient]);
  const ticketApi = useTicketApi();
  const { show: showAlert, alertProps } = useAppAlert();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  // The tickets card sits inside the content column, so its onLayout y is
  // relative to that column; add the column's own offset (below the cover)
  // to get a scroll position.
  const contentY = useRef(0);
  const ticketsY = useRef(0);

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
  const [people, setPeople] = useState<ProfileSummaryLite[]>([]);
  const [calAdded, setCalAdded] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reasonPrompt, setReasonPrompt] = useState<ReasonPrompt | null>(null);
  const calBusy = useRef(false);
  const rsvpLock = useRef(false);
  const checkoutLock = useRef(false);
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
        setPeople((participants?.items ?? []).map((p) => p.profile));
        setError(null);
      })
      .catch((e: unknown) => {
        setError(
          ApiError.isApiError(e) && e.isNotFound
            ? "This event isn't available any more."
            : friendlyTicketMessage(e, "We couldn't load this event. Please try again."),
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

  // Coming back from checkout changes stock, any held tickets and the tickets
  // this person now owns.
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
      void ticketApi
        .myTickets({ eventId: id })
        .then((mine) =>
          setMyTicketCount(
            mine.items.filter((t) => t.status === "VALID" || t.status === "CHECKED_IN").length,
          ),
        )
        .catch(() => undefined);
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
    if (checkoutLock.current) return;
    checkoutLock.current = true;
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
      checkoutLock.current = false;
      setCheckoutBusy(false);
    }
  };

  const refresh = useCallback(() => {
    setRefreshing(true);
    void load();
  }, [load]);

  const changeRsvp = useCallback(
    async (target: RsvpStatus | "REMOVE") => {
      if (rsvpLock.current) return;
      rsvpLock.current = true;
      setRsvpBusy(true);
      setActionError(null);
      try {
        if (target === "REMOVE") {
          const r = await eventApi.removeRsvp(id);
          setDetail((prev) => prev && { ...prev, myRsvp: null, counts: r.counts });
        } else {
          const r = await eventApi.setRsvp(id, target);
          setDetail((prev) => prev && { ...prev, myRsvp: r.status, counts: r.counts });
          if (target === "GOING" && r.status === "WAITLISTED") {
            showAlert({
              tone: "info",
              title: "You're on the waitlist",
              message: "This event is full. We'll move you in if a spot opens up.",
            });
          }
        }
      } catch (e) {
        setActionError(friendlyTicketMessage(e, "Couldn't update your RSVP. Please try again."));
      } finally {
        rsvpLock.current = false;
        setRsvpBusy(false);
        void load();
      }
    },
    [eventApi, id, load, showAlert],
  );

  const toggleFollow = async (organizerId: string, following: boolean) => {
    const social = createSocialApi(apiClient);
    setFollowOverride(!following);
    try {
      await (following ? social.unfollow(organizerId) : social.follow(organizerId));
    } catch {
      setFollowOverride(following);
      setActionError("Couldn't update who you follow. Please try again.");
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
      setActionError("Couldn't update your saved events. Please try again.");
    }
  }, [detail, eventApi, id]);

  const publish = useCallback(async () => {
    try {
      await eventApi.publishEvent(id);
      void load();
    } catch (e) {
      setActionError(friendlyTicketMessage(e, "Couldn't publish the event. Please try again."));
    }
  }, [eventApi, id, load]);

  const cancelEvent = useCallback(() => {
    setReasonPrompt({
      title: "Cancel this event?",
      // Same wording as the organiser's ticketing screens (ticketing-setup CANCEL_EVENT_EXPLANATION).
      description:
        "If you cancel this event, every paid ticket is refunded to the buyer automatically, and nobody else can book. " +
        "You don't need to refund anyone by hand. Money already refunded can't be paid out to you.",
      label: "Reason for attendees (optional)",
      confirmLabel: "Cancel event",
      destructive: true,
      required: false,
      maxLength: 1000,
      onSubmit: async (reason) => {
        try {
          await eventApi.cancelEvent(id, reason || undefined);
          void load();
          return null;
        } catch (e) {
          return friendlyTicketMessage(e, "Couldn't cancel the event. Please try again.");
        }
      },
    });
  }, [eventApi, id, load]);

  const deleteEvent = useCallback(() => {
    showAlert({
      tone: "warning",
      title: "Delete this event?",
      message: "This can't be undone.",
      actions: [
        { label: "Keep event", style: "cancel" },
        {
          label: "Delete",
          style: "destructive",
          onPress: () => {
            eventApi
              .deleteEvent(id)
              .then(() => {
                if (router.canGoBack()) router.back();
                else router.replace("/(app)/events" as never);
              })
              .catch((e) =>
                setActionError(friendlyTicketMessage(e, "Couldn't delete the event. Please try again.")),
              );
          },
        },
      ],
    });
  }, [eventApi, id, router, showAlert]);

  const openLink = useCallback(async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      setActionError("Couldn't open that link.");
    }
  }, []);

  const openMap = useCallback(async (place: string) => {
    try {
      await Linking.openURL(mapsUrl(place));
    } catch {
      try {
        await Linking.openURL(mapsWebUrl(place));
      } catch {
        setActionError("Couldn't open your maps app.");
      }
    }
  }, []);

  const share = useCallback(async () => {
    if (!detail) return;
    const e = detail.event;
    const when = formatEventDate(e.startsAt, e.timezone);
    try {
      await Share.share({
        message: `${e.title} — ${when}\n${eventShareUrl(e.id)}`,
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
        url: e.eventMode === "ONLINE_EXTERNAL" ? safeWebUrl(e.externalUrl) : null,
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
        setActionError("No calendar on this device can take events.");
      }
    } finally {
      calBusy.current = false;
    }
  };

  const scrollToTickets = () =>
    scrollRef.current?.scrollTo({
      y: Math.max(contentY.current + ticketsY.current - 72, 0),
      animated: true,
    });

  // The floating back button is the only way out while loading or after an error.
  const backButton = (
    <Pressable
      onPress={safeBack}
      accessibilityRole="button"
      accessibilityLabel="Go back"
      style={[s.navBtn, s.navBtnSolid, { top: insets.top + 12, left: Spacing.three, backgroundColor: theme.backgroundElement }]}
    >
      <Ionicons name="chevron-back" size={22} color={theme.text} />
    </Pressable>
  );

  if (loading) {
    return (
      <ThemedView style={s.root}>
        <StatusBar style="auto" />
        <EventDetailSkeleton />
        {backButton}
      </ThemedView>
    );
  }
  if (error || !detail) {
    return (
      <ThemedView style={s.root}>
        <StatusBar style="auto" />
        <ErrorState message={error ?? "This event isn't available any more."} onRetry={load} />
        {backButton}
      </ThemedView>
    );
  }

  const e = detail.event;
  const phase = eventPhase(e, now);
  const cancelled = phase === "cancelled";
  const isDraft = phase === "draft";
  const ended = phase === "ended";
  const started = phase === "started";
  const closed = cancelled || isDraft || ended;
  const rsvpBlocked = closed || started;
  const isOnline = e.eventMode === "ONLINE_EXTERNAL";
  const onlineLink = isOnline ? safeWebUrl(e.externalUrl) : null;
  const organizerName = detail.businessAccountName
    ? detail.businessAccountName
    : detail.organizer
      ? (detail.organizer.displayName ?? `@${detail.organizer.username}`)
      : "Diasporum member";
  const published = detail.organizerStats?.publishedEvents ?? 0;
  const followed = followOverride ?? detail.organizerStats?.followed ?? null;
  const spotsLeft =
    e.capacity !== null ? Math.max(e.capacity - detail.counts.going, 0) : null;
  const full = spotsLeft === 0;
  const capacityFill =
    e.capacity !== null && e.capacity > 0
      ? Math.min(detail.counts.going / e.capacity, 1)
      : 0;
  const priceText = buyablePriceSummary(ticketTypes) ?? "";
  const soldOut = ticketed && allUnavailable(ticketTypes);
  const sellable = ticketed && !closed;
  const resumable = resume?.reservation ?? null;
  const canCheckout = sellable && !soldOut && (chosen !== null || resumable !== null);
  // Same urgency rule as the list card: nearly full or already waitlisting.
  const fewSpotsLeft =
    !closed &&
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
  const dayBadge = eventDayBadge(e.startsAt, e.timezone);
  const about = e.description ?? "";
  const aboutLong = about.length > ABOUT_FOLD;
  const stackSegments = fontScale > 1.25;

  const urgencyPill = (
    <View style={[s.badge, { backgroundColor: theme.warningSubtle }]}>
      <ThemedText style={[TextStyles.tabLabel, { color: theme.warning }]}>{urgency}</ThemedText>
    </View>
  );

  // ---- action bar ---------------------------------------------------------
  const plural = (n: number) => (n === 1 ? "1 ticket" : `${n} tickets`);
  let bar: React.ReactNode;
  if (ticketed) {
    let top = priceText;
    let bottom: string | null = "Choose your tickets";
    let label = "Get tickets";
    let tone: "neutral" | "success" | "warning" = "neutral";
    if (cancelled) {
      top = "Event cancelled";
      bottom = myTicketCount > 0 ? "Your tickets are refunded automatically." : null;
      label = "Cancelled";
      tone = "warning";
    } else if (isDraft) {
      bottom = "Publish the event to sell tickets.";
      label = "Not published";
    } else if (ended) {
      top = "This event has ended";
      bottom = null;
      label = "Event ended";
    } else if (soldOut) {
      const why = unavailableLabel(ticketTypes);
      const opens = salesOpenLabel(ticketTypes, e.timezone);
      top = opens ?? why;
      bottom =
        opens !== null
          ? "Tickets aren't on sale yet."
          : why === "Sold out"
            ? "Spots can open up if someone doesn't finish paying."
            : null;
      label = opens ?? why;
    } else if (chosen && quoted.quote) {
      top = formatPrice(quoted.quote.totalAmount, quoted.quote.currencyCode);
      bottom = feeIncludedLine(chosen.quantity, quoted.quote.platformFeeAmount, quoted.quote.currencyCode);
      label = "Checkout";
    } else if (chosen && quoted.failed) {
      top = `${formatPrice(chosen.type.priceAmount, chosen.type.currencyCode)} each`;
      bottom = "Total shown at checkout";
      label = "Checkout";
    } else if (chosen) {
      top = "…";
      bottom = plural(chosen.quantity);
      label = "Checkout";
    } else if (resumable) {
      top = "Checkout open";
      bottom = `${plural(resumable.quantity)} held for you`;
      label = "Resume checkout";
    }
    const interactive = sellable && !soldOut;
    bar = (
      <ActionBar error={ticketError ?? actionError}>
        <BarText top={top} bottom={bottom} tone={tone} />
        <BarButton
          label={label}
          busy={checkoutBusy}
          disabled={!interactive}
          onPress={() => (canCheckout ? void checkout() : scrollToTickets())}
          accessibilityHint={!canCheckout && interactive ? "Shows the ticket types to choose from" : undefined}
        />
      </ActionBar>
    );
  } else {
    const r = rsvpBarState({ phase, myRsvp: detail.myRsvp, full, spotsLeft });
    bar = (
      <ActionBar error={actionError}>
        <BarText top={r.headline} bottom={r.detail} tone={r.tone} />
        {r.interested ? (
          <BarButton
            label={r.interested.selected ? "Interested ✓" : "Interested"}
            tone="outline"
            selected={r.interested.selected}
            busy={rsvpBusy}
            onPress={() => void changeRsvp(r.interested?.selected ? "REMOVE" : "INTERESTED")}
          />
        ) : null}
        {r.primary ? (
          <BarButton
            label={r.primary.label}
            tone={r.primary.tone}
            busy={rsvpBusy}
            onPress={() => void changeRsvp(r.primary!.target)}
          />
        ) : null}
        {!r.primary && myTicketCount > 0 && cancelled ? (
          <BarButton label="My tickets" tone="outline" onPress={() => router.push("/(app)/events/tickets" as never)} />
        ) : null}
      </ActionBar>
    );
  }

  // Ticketed events keep RSVP as a lighter secondary choice inside the page.
  const rsvpSection = ticketed && !rsvpBlocked ? (
    <Card style={s.card}>
      <ThemedText style={s.overline} themeColor="textSecondary">ARE YOU GOING?</ThemedText>
      <View style={[s.segControl, stackSegments && s.segControlStacked, { backgroundColor: theme.backgroundElement }]}>
        {(
          [
            ["GOING", full && detail.myRsvp !== "GOING" ? "Join waitlist" : "Going"],
            ["INTERESTED", "Interested"],
            ["NOT_GOING", "Not going"],
          ] as const
        ).map(([status, label]) => {
          const active = detail.myRsvp === status || (status === "GOING" && detail.myRsvp === "WAITLISTED");
          return (
            <Pressable
              key={status}
              onPress={() => void changeRsvp(status)}
              disabled={rsvpBusy}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: active, disabled: rsvpBusy }}
              style={[s.segBtn, active && { backgroundColor: theme.brand }, rsvpBusy && { opacity: 0.6 }]}
            >
              <ThemedText style={[s.segBtnText, active && { color: theme.textOnBrand }]}>
                {detail.myRsvp === "WAITLISTED" && status === "GOING" ? "Waitlisted" : label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
      {detail.myRsvp === "WAITLISTED" ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          You&apos;re on the waitlist. You&apos;ll get a spot if one opens up.
        </ThemedText>
      ) : null}
    </Card>
  ) : null;

  const attendeeTotal = detail.counts.going + detail.counts.interested + detail.counts.waitlisted;

  return (
    <View style={[s.root, { backgroundColor: theme.surface }]}>
      <StatusBar style="auto" />
      <View style={{ height: insets.top }} />
      <ScrollView
        ref={scrollRef}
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
        contentContainerStyle={s.scrollContent}
      >
        <View style={s.hero}>
          <EventCover eventId={e.id} coverMediaId={e.coverMediaId} style={s.cover} />
        </View>

        <View
          style={s.content}
          onLayout={(ev) => {
            contentY.current = ev.nativeEvent.layout.y;
          }}
        >
          {/* Status banners */}
          {cancelled && (
            <View style={[s.banner, { backgroundColor: theme.dangerSubtle }]}>
              <Ionicons name="alert-circle" size={20} color={theme.danger} />
              <View style={s.flexOne}>
                <ThemedText style={[s.bannerTitle, { color: theme.danger }]}>This event was cancelled</ThemedText>
                {e.cancelReason ? (
                  <ThemedText style={[s.bannerBody, { color: theme.danger }]}>{e.cancelReason}</ThemedText>
                ) : null}
                {ticketed ? (
                  <ThemedText style={[s.bannerBody, { color: theme.danger }]}>
                    Tickets are refunded in full, fees included. You don&apos;t need to ask.
                  </ThemedText>
                ) : null}
              </View>
            </View>
          )}
          {isDraft && (
            <View style={[s.banner, { backgroundColor: theme.warningSubtle }]}>
              <Ionicons name="eye-off-outline" size={20} color={theme.warning} />
              <ThemedText style={[s.bannerTitle, s.flexOne, { color: theme.warning }]}>
                Draft. Only you can see this event.
              </ThemedText>
            </View>
          )}
          {ended && (
            <View style={[s.banner, { backgroundColor: theme.surfaceRaised }]}>
              <Ionicons name="checkmark-done-outline" size={20} color={theme.textSecondary} />
              <ThemedText style={[s.bannerTitle, s.flexOne, { color: theme.textSecondary }]}>
                This event has ended.
              </ThemedText>
            </View>
          )}
          {started && (
            <View style={[s.banner, { backgroundColor: theme.surfaceRaised }]}>
              <Ionicons name="time-outline" size={20} color={theme.textSecondary} />
              <ThemedText style={[s.bannerTitle, s.flexOne, { color: theme.textSecondary }]}>
                {ticketed ? "This event is under way." : "This event has started. RSVPs are closed."}
              </ThemedText>
            </View>
          )}

          {/* Title: date badge, name, host */}
          <View style={s.titleRow}>
            <DateBadge day={dayBadge.day} month={dayBadge.month} />
            <View style={s.titleText}>
              <ThemedText style={TextStyles.title} accessibilityRole="header">{e.title}</ThemedText>
              <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                Hosted by {organizerName}
              </ThemedText>
            </View>
          </View>

          <View style={s.eyebrow}>
            {detail.category && (
              <View style={[s.badge, { backgroundColor: theme.categoryEventsSubtle }]}>
                <Ionicons name="calendar-outline" size={12} color={theme.categoryEvents} />
                <ThemedText style={[TextStyles.tabLabel, { color: theme.categoryEvents }]}>
                  {detail.category.displayName}
                </ThemedText>
              </View>
            )}
            <View style={[s.badge, { backgroundColor: theme.surfaceRaised }]}>
              <Ionicons
                name={e.visibilityScope === "COUNTRY" ? "globe-outline" : "people-outline"}
                size={12}
                color={theme.textSecondary}
              />
              <ThemedText style={[TextStyles.tabLabel, s.flexShrink]} themeColor="textSecondary">
                {host}
              </ThemedText>
            </View>
            {urgency && !ticketed ? urgencyPill : null}
          </View>

          {/* Facts: when, where, tickets */}
          <Card style={s.factsCard}>
            <FactRow
              icon="time-outline"
              actionLabel={closed ? undefined : calAdded ? "Added to calendar" : "Add to calendar"}
              actionIcon="calendar-outline"
              actionDone={calAdded}
              actionHint={calAdded ? "Adds it again if you removed it" : undefined}
              onAction={() => void addToCalendar()}
            >
              <ThemedText style={TextStyles.name}>
                {formatEventRange(e.startsAt, e.endsAt, e.timezone)}
              </ThemedText>
              {e.timezone !== deviceTimezone() ? (
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                  {e.timezone}
                </ThemedText>
              ) : null}
            </FactRow>
            {isOnline ? (
              <FactRow
                divider
                icon="videocam-outline"
                actionLabel={onlineLink ? "Join online" : undefined}
                actionIcon="open-outline"
                onAction={onlineLink ? () => void openLink(onlineLink) : undefined}
              >
                <ThemedText style={TextStyles.name}>Online event</ThemedText>
                {onlineLink ? (
                  <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
                    {shortUrl(onlineLink)}
                  </ThemedText>
                ) : null}
              </FactRow>
            ) : e.locationName ? (
              <FactRow
                divider
                icon="location-outline"
                actionLabel="Open in Maps"
                actionIcon="map-outline"
                onAction={() => void openMap(e.locationName as string)}
              >
                <ThemedText style={TextStyles.name}>{e.locationName}</ThemedText>
              </FactRow>
            ) : null}
            {ticketed ? (
              <FactRow divider icon="ticket-outline">
                <ThemedText style={TextStyles.name}>
                  {priceText ? `${priceText} · E-tickets with QR code` : "E-tickets with QR code"}
                </ThemedText>
                {detail.tickets ? (
                  <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                    {refundLine(detail.tickets, e.timezone, now)}
                  </ThemedText>
                ) : null}
              </FactRow>
            ) : null}
          </Card>

          {myTicketCount > 0 && (
            <Pressable
              onPress={() => router.push("/(app)/events/tickets" as never)}
              accessibilityRole="button"
              accessibilityLabel="View your tickets"
              style={[s.banner, s.ticketBanner, { backgroundColor: theme.successSurface }]}
            >
              <Ionicons name="ticket" size={20} color={theme.success} />
              <ThemedText style={[s.bannerTitle, s.flexOne, { color: theme.success }]}>
                {myTicketCount === 1
                  ? "You have 1 ticket for this event"
                  : `You have ${myTicketCount} tickets for this event`}
              </ThemedText>
              <Ionicons name="chevron-forward" size={18} color={theme.success} />
            </Pressable>
          )}

          {/* Who's attending */}
          <Card style={s.card}>
            <ThemedText style={s.overline} themeColor="textSecondary">WHO’S ATTENDING</ThemedText>
            <View style={s.attendeeRow}>
              <AttendeeStack people={people} total={attendeeTotal} />
              <View style={s.flexOne}>
                <ThemedText style={TextStyles.name}>
                  {detail.counts.attending} attending
                  {e.capacity !== null && !ticketed ? ` of ${e.capacity}` : ""}
                  {" · "}
                  {detail.counts.interested} interested
                  {detail.counts.waitlisted > 0 ? ` · ${detail.counts.waitlisted} waitlisted` : ""}
                </ThemedText>
                {people.length > 0 && (
                  <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
                    {people.map((p) => p.displayName ?? p.username).join(", ")}
                  </ThemedText>
                )}
              </View>
            </View>
            {/* Capacity limits RSVPs; ticketed events are limited by ticket stock. */}
            {e.capacity !== null && e.capacity > 0 && !ticketed && (
              <View style={s.capacityBlock}>
                <View style={[s.capacityTrack, { backgroundColor: theme.selected }]}>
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
                  {full ? "Event full" : `${spotsLeft} spots left`}
                  {full && detail.counts.waitlisted > 0 ? ` · ${detail.counts.waitlisted} on the waitlist` : ""}
                </ThemedText>
              </View>
            )}
            {/* The list holds RSVPs only; ticket holders are not named. */}
            {attendeeTotal > 0 && (
              <Pressable
                onPress={() => router.push(`/(app)/events/participants/${e.id}` as never)}
                accessibilityRole="button"
                accessibilityLabel="View all participants"
                style={s.textAction}
              >
                <ThemedText style={[TextStyles.labelSmall, s.link]}>View all participants</ThemedText>
                <Ionicons name="chevron-forward" size={14} color={theme.brand} />
              </Pressable>
            )}
          </Card>

          {ticketed ? (
            <View
              onLayout={(ev) => {
                ticketsY.current = ev.nativeEvent.layout.y;
              }}
            >
              <Card style={s.card}>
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
                  {ticketTypes.length > 1 ? "One ticket type per order. " : ""}Service fees and promo codes show at checkout.
                </ThemedText>
              </Card>
            </View>
          ) : null}

          {rsvpSection}

          <Card style={s.card}>
            <ThemedText style={TextStyles.headline}>About</ThemedText>
            <ThemedText style={TextStyles.body} themeColor="textSecondary" numberOfLines={aboutLong && !aboutOpen ? 6 : undefined}>
              {about}
            </ThemedText>
            {aboutLong ? (
              <Pressable
                onPress={() => setAboutOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel={aboutOpen ? "Show less" : "Read more"}
                style={s.textAction}
              >
                <ThemedText style={[TextStyles.labelSmall, s.link]}>{aboutOpen ? "Show less" : "Read more"}</ThemedText>
              </Pressable>
            ) : null}
          </Card>

          {/* Organiser */}
          <Card style={[s.card, s.organiser]}>
            <Avatar
              name={organizerName}
              mediaId={detail.businessAccountName ? null : detail.organizer?.avatarMediaId}
              userId={detail.businessAccountName ? null : detail.organizer?.id}
              size={44}
              shape={detail.businessAccountName ? "rounded" : "circle"}
            />
            <View style={s.organiserText}>
              <ThemedText style={TextStyles.name}>{organizerName}</ThemedText>
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                {published > 0 ? `Organiser · ${published === 1 ? "1 event" : `${published} events`}` : "Organiser"}
              </ThemedText>
            </View>
            {followed !== null && detail.organizer ? (
              <Pressable
                onPress={() => void toggleFollow(detail.organizer!.id, followed)}
                accessibilityRole="button"
                accessibilityLabel={followed ? `Unfollow ${organizerName}` : `Follow ${organizerName}`}
                style={[
                  s.follow,
                  followed
                    ? { backgroundColor: theme.surface, borderColor: theme.borderDefault }
                    : { backgroundColor: theme.brand, borderColor: theme.brand },
                ]}
              >
                <ThemedText style={[TextStyles.buttonSmall, !followed && { color: theme.textOnBrand }]}>
                  {followed ? "Following" : "Follow"}
                </ThemedText>
              </Pressable>
            ) : null}
          </Card>

          {/* Manager actions */}
          {detail.canManage && (
            <Card style={s.card}>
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
                {!cancelled && !isDraft && !ended && (
                  <ManageBtn label="Cancel event" icon="close-circle-outline" onPress={cancelEvent} danger />
                )}
                {!started && !ended && (
                  <ManageBtn label="Delete" icon="trash-outline" onPress={deleteEvent} danger />
                )}
              </View>
            </Card>
          )}

          {/* Report */}
          {!detail.canManage && (
            <Pressable
              onPress={() => setReportOpen(true)}
              style={s.reportBtn}
              accessibilityRole="button"
              accessibilityLabel="Report event"
            >
              <Ionicons name="flag-outline" size={16} color={theme.textSecondary} />
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                Report this event
              </ThemedText>
            </Pressable>
          )}
        </View>
      </ScrollView>

      {bar}
      <AppAlert {...alertProps} />

      <ReportSheet
        visible={reportOpen}
        title="Report this event"
        onClose={() => setReportOpen(false)}
        onSubmit={(input) => eventApi.reportEvent(id, input.reason, input.details)}
      />
      {reasonPrompt ? <ReasonSheet prompt={reasonPrompt} onClose={() => setReasonPrompt(null)} /> : null}

      {/* Floating nav: inside the inset hero, then a solid bar once it has scrolled away */}
      <View
        style={[
          s.floatingHeader,
          { top: insets.top },
          pastHero && { backgroundColor: theme.surface, borderBottomColor: theme.borderSubtle, borderBottomWidth: 1 },
        ]}
        pointerEvents="box-none"
      >
        <Pressable
          onPress={safeBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={[s.navBtn, { backgroundColor: pastHero ? "transparent" : theme.surfaceRaised }]}
        >
          <Ionicons name="chevron-back" size={22} color={theme.text} />
        </Pressable>
        <View style={s.navActions}>
          {!isDraft && (
            <Pressable
              onPress={() => void share()}
              accessibilityRole="button"
              accessibilityLabel="Share event"
              style={[s.navBtn, { backgroundColor: pastHero ? "transparent" : theme.surfaceRaised }]}
            >
              <Ionicons name="share-outline" size={21} color={theme.text} />
            </Pressable>
          )}
          <Pressable
            onPress={() => void toggleSave()}
            accessibilityRole="button"
            accessibilityLabel={detail.saved ? "Remove from saved events" : "Save event"}
            accessibilityState={{ selected: detail.saved }}
            style={[s.navBtn, { backgroundColor: pastHero ? "transparent" : theme.surfaceRaised }]}
          >
            <Ionicons
              name={detail.saved ? "bookmark" : "bookmark-outline"}
              size={21}
              color={detail.saved ? theme.brand : theme.text}
            />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** The hero sits inset from the screen edges; the floating buttons sit inside it. */
const HERO_INSET = Spacing.three;

const createS = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  scrollContent: { paddingTop: Spacing.two, paddingBottom: Spacing.five },
  flexOne: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  hero: {
    marginHorizontal: HERO_INSET,
    borderRadius: BorderRadius.xl,
    overflow: "hidden",
  },
  cover: { width: "100%", height: HERO_HEIGHT, aspectRatio: undefined, borderRadius: 0 },
  content: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    gap: 12,
  },
  floatingHeader: {
    position: "absolute",
    left: 0,
    right: 0,
    paddingHorizontal: HERO_INSET + 12,
    paddingTop: Spacing.two + 12,
    paddingBottom: Spacing.two,
    zIndex: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  navActions: { flexDirection: "row", gap: Spacing.two },
  navBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  navBtnSolid: { position: "absolute", zIndex: 20 },
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.two,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
  },
  ticketBanner: { alignItems: "center" },
  bannerTitle: { ...TextStyles.labelSmall },
  bannerBody: { ...TextStyles.caption, marginTop: 2 },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  titleText: { flex: 1, gap: 2 },
  eyebrow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: Spacing.two },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  card: { padding: Spacing.three, gap: Spacing.two },
  factsCard: { paddingHorizontal: Spacing.three },
  link: { color: theme.brand, flexShrink: 1 },
  attendeeRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  organiser: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
  },
  organiserText: { flexGrow: 1, flexShrink: 1, flexBasis: 120 },
  follow: {
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 16,
    minHeight: 40,
    justifyContent: "center",
  },
  overline: { ...TextStyles.overline },
  ticketsHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: Spacing.two },
  capacityBlock: { gap: 6 },
  capacityTrack: { height: 6, borderRadius: 3, overflow: "hidden" },
  capacityFill: { height: 6, borderRadius: 3 },
  textAction: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44, alignSelf: "flex-start" },
  segControl: { flexDirection: "row", borderRadius: BorderRadius.full, padding: 4 },
  segControlStacked: { flexDirection: "column", borderRadius: BorderRadius.lg },
  segBtn: {
    flex: 1,
    borderRadius: BorderRadius.full,
    minHeight: 44,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  segBtnText: { ...TextStyles.labelSmall, textAlign: "center" },
  manageRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  reportBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 44,
  },
});
