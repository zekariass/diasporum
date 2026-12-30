/**
 * EventSalesScreen — organiser sales dashboard for one event
 * (route: /(app)/events/sales/[id]).
 *
 * Tabs:
 * - Overview: tickets sold / checked in / refunded, money from the event
 *   ledger (sales, fees, refunds, paid out, balance) and payout readiness.
 * - Orders: paged order list; a paid order can be refunded by the organiser
 *   (reason required; EVENT_CANCELLED when the event was cancelled).
 * - Refunds: buyer requests to approve / reject, plus refund history.
 * - Payouts: request the available balance to a payout account, history.
 *
 * Reads need an event manager; money actions need the owner / a business
 * finance manager — the backend enforces both and the copy explains a 403.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ApiError } from "@/core/api/api-error";
import { safeBack } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { RowSkeleton, StateView } from "@/shared/components/screen-states";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { ReasonSheet, type ReasonPrompt } from "../components/reason-sheet";
import { StatusChip, SummaryRow } from "../components/ticket-ui";
import { createEventApi } from "../services/event-api";
import { createTicketSalesApi } from "../services/ticket-sales-api";
import { createTicketingSetupApi } from "../services/ticketing-setup-api";
import type { EventDetail } from "../types/event-types";
import type {
  OrganiserPayout,
  PayoutAccount,
  SalesSummary,
  TicketOrder,
  TicketRefund,
  SalesBreakdown,
  TicketType,
  TypeSales,
} from "../types/ticket-types";
import { orderStatusLabel, orderStatusTone } from "../utils/ticket-order-state";
import {
  money,
  payoutAccountLabel,
  payoutDescription,
  payoutStatusDetail,
  payoutStatusLabel,
  payoutStatusLine,
  payoutStatusTone,
  pickPayoutAccount,
  refundStatusLabel,
  refundStatusTone,
  refundTypeLabel,
  salesErrorMessage,
  salesMoney,
  sortRefunds,
} from "../utils/ticket-sales";
import { appAlert } from "@/shared/components/alert-host";

type Tab = "overview" | "orders" | "refunds" | "payouts";
const TABS: { key: Tab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "orders", label: "Orders" },
  { key: "refunds", label: "Refunds" },
  { key: "payouts", label: "Payouts" },
];

const REFUNDABLE_ORDER = new Set(["PAID", "PARTIALLY_REFUNDED", "REFUND_REQUESTED"]);

function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function EventSalesScreen() {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { apiClient } = useSession();
  const eventApi = useMemo(() => createEventApi(apiClient), [apiClient]);
  const api = useMemo(() => createTicketSalesApi(apiClient), [apiClient]);
  const setupApi = useMemo(() => createTicketingSetupApi(apiClient), [apiClient]);

  const [tab, setTab] = useState<Tab>("overview");
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [summary, setSummary] = useState<SalesSummary | null>(null);
  const [orders, setOrders] = useState<TicketOrder[]>([]);
  const [ordersCursor, setOrdersCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refunds, setRefunds] = useState<TicketRefund[]>([]);
  const [payouts, setPayouts] = useState<OrganiserPayout[]>([]);
  const [ticketTypes, setTicketTypes] = useState<TicketType[]>([]);
  const [breakdown, setBreakdown] = useState<SalesBreakdown | null>(null);
  const [accounts, setAccounts] = useState<PayoutAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<{ message: string; forbidden: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<ReasonPrompt | null>(null);
  const payoutKey = useRef<string>(Crypto.randomUUID());
  const [accountId, setAccountId] = useState<string | null>(null);

  const loadAccounts = useCallback(
    (businessAccountId: string | null) => {
      api
        .payoutAccounts(businessAccountId)
        .then((a) => setAccounts(a.items))
        .catch(() => setAccounts([]));
    },
    [api],
  );

  const load = useCallback(async () => {
    try {
      const [detail, s, o, r, p] = await Promise.all([
        eventApi.eventDetail(id),
        api.summary(id),
        api.orders(id),
        api.refunds(id),
        api.payouts(id),
      ]);
      // The by-ticket-type breakdown is a nice-to-have: a failure here must not hide the totals.
      // Newer backends send a per-type / per-day breakdown (with check-ins and refunds);
      // older ones don't have the endpoint, so fall back to the plain ticket type list.
      const bd = await Promise.resolve(api.salesBreakdown(id)).catch(() => null);
      setBreakdown(bd && Array.isArray(bd.byType) ? bd : null);
      const types = bd && Array.isArray(bd.byType) && bd.byType.length
        ? null
        : await Promise.resolve(setupApi.ticketTypes(id)).catch(() => null);
      setTicketTypes(types?.items ?? []);
      setEvent(detail);
      setSummary(s);
      setOrders(o.items);
      setOrdersCursor(o.nextCursor);
      setRefunds(r.items);
      setPayouts(p.items);
      setLoadError(null);
    } catch (err) {
      const forbidden = ApiError.isApiError(err) && err.httpStatus === 403;
      setLoadError({
        forbidden,
        message: forbidden
          ? "Only the event's organisers can see sales. If you manage this through a business account, check that the account is active."
          : salesErrorMessage(err, "Check your connection and try again."),
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, eventApi, setupApi, id]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  // Payout accounts only matter for requesting a payout, so they load on their
  // own (never blocking the dashboard) — once the event is known, and again
  // whenever the screen regains focus (back from adding an account).
  const businessAccountId = event?.event.businessAccountId ?? null;
  const eventLoaded = event != null;
  useFocusEffect(
    useCallback(() => {
      if (eventLoaded) loadAccounts(businessAccountId);
    }, [eventLoaded, businessAccountId, loadAccounts]),
  );

  const refresh = useCallback(() => {
    setRefreshing(true);
    void load();
  }, [load]);

  const loadMoreOrders = useCallback(async () => {
    if (!ordersCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api.orders(id, ordersCursor);
      setOrders((prev) => [...prev, ...page.items.filter((o) => !prev.some((x) => x.id === o.id))]);
      setOrdersCursor(page.nextCursor);
    } catch {
      /* the footer keeps offering more; pull-to-refresh resets */
    } finally {
      setLoadingMore(false);
    }
  }, [api, id, loadingMore, ordersCursor]);

  const currency = summary?.currencyCode ?? null;
  const typeRows: TypeRow[] = useMemo(
    () =>
      breakdown && breakdown.byType.length
        ? breakdown.byType.map(rowFromBreakdown)
        : ticketTypes.map(rowFromType),
    [breakdown, ticketTypes],
  );
  const dayRows = useMemo(
    () => (breakdown?.byDay ?? []).filter((d) => d.tickets > 0).slice(-7).reverse(),
    [breakdown],
  );
  const cancelled = !!event?.event.cancelledAt;
  const pending = refunds.filter((r) => r.status === "PENDING");
  const orderNumber = useCallback(
    (orderId: string) => orders.find((o) => o.id === orderId)?.orderNumber ?? null,
    [orders],
  );

  // ── actions ───────────────────────────────────────────────────────────────

  const refundOrder = (o: TicketOrder) =>
    setPrompt({
      title: `Refund ${o.orderNumber}`,
      label: "Reason (shown to the buyer)",
      confirmLabel: "Refund order",
      required: true,
      onSubmit: async (reason) => {
        try {
          const res = await api.refundOrder(id, {
            orderId: o.id,
            refundType: cancelled ? "EVENT_CANCELLED" : "ORGANISER_INITIATED",
            reason,
          });
          setRefunds((prev) => [...res.items, ...prev.filter((r) => !res.items.some((x) => x.id === r.id))]);
          void load();
          return null;
        } catch (err) {
          return salesErrorMessage(err);
        }
      },
    });

  const approve = async (r: TicketRefund) => {
    setBusy(r.id);
    try {
      const next = await api.approveRefund(r.id);
      setRefunds((prev) => prev.map((x) => (x.id === r.id ? next : x)));
      void load();
    } catch (err) {
      appAlert("Couldn't approve", salesErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const reject = (r: TicketRefund) =>
    setPrompt({
      title: "Reject refund",
      label: "Note to the buyer (optional)",
      confirmLabel: "Reject refund",
      required: false,
      onSubmit: async (note) => {
        try {
          const next = await api.rejectRefund(r.id, note || undefined);
          setRefunds((prev) => prev.map((x) => (x.id === r.id ? next : x)));
          return null;
        } catch (err) {
          return salesErrorMessage(err);
        }
      },
    });

  const usableAccounts = accounts.filter((a) => a.verificationStatus !== "REJECTED");
  const account = usableAccounts.find((a) => a.id === accountId) ?? pickPayoutAccount(accounts);
  const openAccounts = () =>
    router.push({
      pathname: "/(app)/events/payout-accounts",
      params: {
        ...(businessAccountId ? { businessAccountId } : {}),
        ...(summary?.currencyCode ? { currency: summary.currencyCode } : {}),
      },
    } as never);
  const requestPayout = () => {
    if (!summary || !account) return;
    appAlert(
      "Request payout?",
      `${money(summary.payout.availableBalance, currency)} will be sent to ${payoutAccountLabel(account)} once Diasporum approves it.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Request payout",
          onPress: async () => {
            setBusy("payout");
            try {
              const p = await api.requestPayout(id, account.id, payoutKey.current);
              payoutKey.current = Crypto.randomUUID();
              setPayouts((prev) => [p, ...prev.filter((x) => x.id !== p.id)]);
              void load();
            } catch (err) {
              appAlert("Couldn't request payout", salesErrorMessage(err));
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  // ── render ────────────────────────────────────────────────────────────────

  const header = (
    <View style={[styles.header, { borderBottomColor: theme.border }]}>
      <Pressable
        onPress={safeBack}
        hitSlop={8}
        style={[styles.backBtn, { backgroundColor: theme.backgroundElement }]}
        accessibilityRole="button"
        accessibilityLabel="Back"
      >
        <Ionicons name="chevron-back" size={20} color={theme.text} />
      </Pressable>
      <View style={styles.headerCopy}>
        <ThemedText style={styles.headerTitle}>Sales</ThemedText>
        {event ? (
          <ThemedText style={styles.headerSub} themeColor="textSecondary" numberOfLines={2}>
            {event.event.title}
          </ThemedText>
        ) : null}
      </View>
      <Pressable
        onPress={() => router.push(`/(app)/events/ticketing/${id}` as never)}
        hitSlop={4}
        style={[styles.backBtn, { backgroundColor: theme.backgroundElement }]}
        accessibilityRole="button"
        accessibilityLabel="Ticket setup"
      >
        <Ionicons name="options-outline" size={20} color={theme.text} />
      </Pressable>
    </View>
  );

  const tabBar = (
    <View style={[styles.tabBarWrap, { borderBottomColor: theme.border }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabBar}
        accessibilityRole="tablist"
      >
        {TABS.map((t) => {
          const active = t.key === tab;
          const count = t.key === "refunds" ? pending.length : 0;
          return (
            <Pressable
              key={t.key}
              onPress={() => setTab(t.key)}
              style={styles.tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={count ? `${t.label}, ${count} awaiting decision` : t.label}
            >
              <View style={styles.tabLabelRow}>
                <ThemedText
                  style={[styles.tabLabel, active && { color: theme.brand, fontWeight: "700" }]}
                  themeColor={active ? undefined : "textSecondary"}
                >
                  {t.label}
                </ThemedText>
                {count ? (
                  <View style={[styles.tabBadge, { backgroundColor: theme.warning }]}>
                    <ThemedText style={styles.tabBadgeText}>{count}</ThemedText>
                  </View>
                ) : null}
              </View>
              <View style={[styles.tabLine, active && { backgroundColor: theme.brand }]} />
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );

  const refreshControl = (
    <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.brand} />
  );

  let body: React.ReactNode;
  if (loading) {
    body = <RowSkeleton rows={5} avatarSize={36} label="Loading sales" />;
  } else if (loadError || !summary || !event) {
    body = loadError?.forbidden ? (
      <StateView icon="lock-closed-outline" title="Organisers only" body={loadError.message} />
    ) : (
      <StateView
        icon="cloud-offline-outline"
        tone="error"
        title="Couldn't load sales"
        body={loadError?.message}
        actionLabel="Try again"
        actionIcon="refresh"
        onAction={() => {
          setLoading(true);
          void load();
        }}
      />
    );
  } else if (!currency) {
    body = (
      <StateView
        icon="ticket-outline"
        tone="primary"
        title="No ticket sales yet"
        body="Turn on ticket sales and add ticket types to start selling."
        actionLabel="Set up tickets"
        onAction={() => router.push(`/(app)/events/ticketing/${id}` as never)}
      />
    );
  } else if (tab === "overview") {
    const m = salesMoney(summary);
    body = (
      <ScrollView contentContainerStyle={styles.content} refreshControl={refreshControl}>
        {pending.length ? (
          <Pressable
            onPress={() => setTab("refunds")}
            style={[styles.banner, { backgroundColor: theme.warningSurface }]}
            accessibilityRole="button"
          >
            <Ionicons name="alert-circle-outline" size={18} color={theme.warning} />
            <ThemedText style={[styles.bannerText, { color: theme.warning }]}>
              {pending.length === 1 ? "1 refund request needs" : `${pending.length} refund requests need`} your decision
            </ThemedText>
            <Ionicons name="chevron-forward" size={16} color={theme.warning} />
          </Pressable>
        ) : null}
        {cancelled ? (
          <View
            style={[styles.banner, { backgroundColor: theme.dangerSubtle }]}
            accessibilityRole="alert"
          >
            <Ionicons name="close-circle-outline" size={18} color={theme.danger} />
            <ThemedText style={[styles.bannerText, { color: theme.danger }]}>
              This event was cancelled. Paid tickets are refunded to buyers automatically, and payouts stay paused
              until that is done.
            </ThemedText>
          </View>
        ) : null}
        {summary.ticketsSold === 0 && summary.ordersPaid === 0 ? (
          <View style={[styles.banner, { backgroundColor: theme.infoSurface }]}>
            <Ionicons name="information-circle-outline" size={18} color={theme.info} />
            <ThemedText style={[styles.bannerText, { color: theme.info }]}>
              No tickets sold yet. Sales, fees and your balance will show up here after the first order.
            </ThemedText>
          </View>
        ) : null}
        <View style={styles.stats}>
          <Stat label="Tickets sold" value={summary.ticketsSold} />
          <Stat label="Checked in" value={summary.ticketsCheckedIn} />
          <Stat label="Refunded" value={summary.ticketsRefunded} />
          <Stat label="Paid orders" value={summary.ordersPaid} />
        </View>
        <Card title="Money">
          <SummaryRow label="Ticket sales" value={money(m.gross, currency)} />
          <SummaryRow label="Booking fees you covered" value={`− ${money(m.fees, currency)}`} />
          <SummaryRow label="Refunds" value={`− ${money(m.refunds, currency)}`} />
          <SummaryRow label="Paid out" value={`− ${money(m.paidOut, currency)}`} />
          <SummaryRow label="Balance" value={money(m.balance, currency)} emphasis />
          {summary.payout.pendingPayouts > 0 ? (
            <SummaryRow
              label="In requested payouts"
              value={money(summary.payout.pendingPayouts, currency)}
            />
          ) : null}
        </Card>
        {typeRows.length ? (
          <Card title="By ticket type">
            {typeRows.map((t) => (
              <TicketTypeRow key={t.id} row={t} currency={currency} />
            ))}
          </Card>
        ) : null}
        {dayRows.length ? (
          <Card title="Sales by day">
            {dayRows.map((d) => (
              <SummaryRow
                key={d.date}
                label={dayLabel(d.date)}
                value={`${d.tickets} ticket${d.tickets === 1 ? "" : "s"} · ${money(d.grossRevenue, currency)}`}
              />
            ))}
          </Card>
        ) : null}
        <Card title="Payout">
          <ThemedText style={styles.cardText}>{payoutStatusLine(summary.payout, currency)}</ThemedText>
          <Pressable onPress={() => setTab("payouts")} accessibilityRole="button" style={styles.linkBtn}>
            <ThemedText style={[styles.link, { color: theme.brand }]}>Go to payouts</ThemedText>
          </Pressable>
        </Card>
      </ScrollView>
    );
  } else if (tab === "orders") {
    body = (
      <FlatList
        data={orders}
        keyExtractor={(o) => o.id}
        refreshControl={refreshControl}
        onEndReached={() => void loadMoreOrders()}
        onEndReachedThreshold={0.4}
        contentContainerStyle={orders.length ? styles.listContent : styles.emptyContent}
        ListEmptyComponent={
          <StateView icon="receipt-outline" title="No orders yet" body="Orders appear here as people buy tickets." />
        }
        ListFooterComponent={
          loadingMore ? <ActivityIndicator style={styles.footer} color={theme.textSecondary} /> : undefined
        }
        renderItem={({ item: o }) => (
          <View style={[styles.row, { borderBottomColor: theme.border }]}>
            <View style={styles.rowMain}>
              <View style={styles.rowTitleLine}>
                <ThemedText style={[styles.rowTitle, styles.rowTitleText]}>{o.orderNumber}</ThemedText>
                <StatusChip label={orderStatusLabel(o.status)} tone={orderStatusTone(o.status)} />
              </View>
              <ThemedText style={styles.rowSub} themeColor="textSecondary">
                {[
                  o.buyerName ?? null,
                  o.quantity ? `${o.quantity} ticket${o.quantity === 1 ? "" : "s"}` : null,
                  money(o.totalAmount, o.currencyCode),
                  o.discountAmount > 0 ? `${money(o.discountAmount, o.currencyCode)} off` : null,
                  when(o.paidAt ?? o.createdAt),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </ThemedText>
            </View>
            {REFUNDABLE_ORDER.has(o.status) ? (
              <Pressable
                onPress={() => refundOrder(o)}
                hitSlop={4}
                style={[styles.smallBtn, { borderColor: theme.border }]}
                accessibilityRole="button"
                accessibilityLabel={`Refund order ${o.orderNumber}`}
              >
                <ThemedText style={styles.smallBtnText}>Refund</ThemedText>
              </Pressable>
            ) : null}
          </View>
        )}
      />
    );
  } else if (tab === "refunds") {
    const sorted = sortRefunds(refunds);
    body = (
      <FlatList
        data={sorted}
        keyExtractor={(r) => r.id}
        refreshControl={refreshControl}
        contentContainerStyle={sorted.length ? styles.listContent : styles.emptyContent}
        ListEmptyComponent={
          <StateView icon="return-down-back-outline" title="No refunds" body="Refund requests from buyers show up here." />
        }
        renderItem={({ item: r }) => {
          const number = orderNumber(r.orderId);
          return (
            <View style={[styles.refundRow, { borderBottomColor: theme.border }]}>
              <View style={styles.rowTitleLine}>
                <ThemedText style={[styles.rowTitle, styles.rowTitleText]}>{money(r.refundAmount, r.currencyCode)}</ThemedText>
                <StatusChip label={refundStatusLabel(r.status)} tone={refundStatusTone(r.status)} />
              </View>
              <ThemedText style={styles.rowSub} themeColor="textSecondary">
                {[refundTypeLabel(r.refundType), number, when(r.createdAt)].filter(Boolean).join(" · ")}
              </ThemedText>
              {r.reason ? <ThemedText style={styles.reason}>“{r.reason}”</ThemedText> : null}
              {r.status === "PENDING" ? (
                <View style={styles.decisionRow}>
                  <Pressable
                    onPress={() => reject(r)}
                    disabled={busy === r.id}
                    style={[styles.decisionBtn, { borderColor: theme.border }]}
                    accessibilityRole="button"
                    accessibilityLabel="Reject refund"
                  >
                    <ThemedText style={styles.smallBtnText}>Reject</ThemedText>
                  </Pressable>
                  <Pressable
                    onPress={() => void approve(r)}
                    disabled={busy === r.id}
                    style={[styles.decisionBtn, { backgroundColor: theme.brand, borderColor: theme.brand }]}
                    accessibilityRole="button"
                    accessibilityLabel="Approve refund"
                  >
                    {busy === r.id ? (
                      <ActivityIndicator size="small" color={theme.textOnBrand} />
                    ) : (
                      <ThemedText style={[styles.smallBtnText, { color: theme.textOnBrand }]}>Approve</ThemedText>
                    )}
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        }}
      />
    );
  } else {
    body = (
      <FlatList
        data={payouts}
        keyExtractor={(p) => p.id}
        refreshControl={refreshControl}
        // The "Pay out to" picker's sheet renders inside this list's header.
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View style={styles.content}>
            <Card title="Available to pay out">
              <ThemedText style={styles.bigMoney}>
                {money(summary.payout.availableBalance, currency)}
              </ThemedText>
              <ThemedText style={styles.cardText} themeColor="textSecondary">
                {payoutStatusLine(summary.payout, currency)}
              </ThemedText>
              {needsOptionSheet(usableAccounts.length) ? (
                <OptionSheetField
                  title="Pay out to"
                  options={usableAccounts.map((a) => ({
                    id: a.id,
                    label: payoutAccountLabel(a),
                  }))}
                  value={account?.id ?? null}
                  onChange={(id) => {
                    if (id != null) setAccountId(id);
                  }}
                  clearable={false}
                />
              ) : usableAccounts.length > 1 ? (
                <View style={styles.accountChips}>
                  {usableAccounts.map((a) => (
                    <Pressable
                      key={a.id}
                      onPress={() => setAccountId(a.id)}
                      style={[
                        styles.accountChip,
                        {
                          borderColor: a.id === account?.id ? theme.brand : theme.border,
                          backgroundColor: a.id === account?.id ? theme.brandSubtle : theme.background,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: a.id === account?.id }}
                      accessibilityLabel={`Pay out to ${payoutAccountLabel(a)}`}
                    >
                      <ThemedText style={styles.accountChipText}>
                        {payoutAccountLabel(a)}
                      </ThemedText>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {account ? (
                <ThemedText style={styles.cardText} themeColor="textSecondary">
                  To {payoutAccountLabel(account)}
                  {account.verificationStatus === "VERIFIED" ? "" : " (awaiting verification)"}
                </ThemedText>
              ) : (
                <ThemedText style={styles.cardText} themeColor="textSecondary">
                  You don&apos;t have a payout account yet. Add one to get paid.
                </ThemedText>
              )}
              {!summary.payout.eligible &&
              (summary.payout.blockedReason === "PAYOUT_BLOCKED_EVENT_CANCELLED" ||
                summary.payout.blockedReason === "PAYOUT_BLOCKED_OPEN_DISPUTE") ? (
                <View
                  style={[styles.banner, { backgroundColor: theme.warningSurface }]}
                  accessibilityRole="alert"
                >
                  <Ionicons name="pause-circle-outline" size={18} color={theme.warning} />
                  <ThemedText style={[styles.bannerText, { color: theme.warning }]}>
                    Payouts are paused for this event. {payoutStatusLine(summary.payout, currency)}
                  </ThemedText>
                </View>
              ) : null}
              <PrimaryButton
                label="Request payout"
                onPress={requestPayout}
                loading={busy === "payout"}
                disabled={!summary.payout.eligible || !account}
              />
              {summary.payout.eligible && !account ? (
                <ThemedText style={styles.cardText} themeColor="textSecondary">
                  Add a payout account first, then you can request this payout.
                </ThemedText>
              ) : null}
              <Pressable onPress={openAccounts} accessibilityRole="button" style={styles.linkBtn}>
                <ThemedText style={[styles.link, { color: theme.brand }]}>
                  {accounts.length ? "Manage payout accounts" : "Add payout account"}
                </ThemedText>
              </Pressable>
            </Card>
            {payouts.length ? (
              <ThemedText style={styles.sectionLabel} themeColor="textSecondary">
                History
              </ThemedText>
            ) : null}
          </View>
        }
        renderItem={({ item: p }) => (
          <View style={[styles.row, { borderBottomColor: theme.border }]}>
            <View style={styles.rowMain}>
              <View style={styles.rowTitleLine}>
                <ThemedText style={[styles.rowTitle, styles.rowTitleText]}>{money(p.netPayoutAmount, p.currencyCode)}</ThemedText>
                <StatusChip label={payoutStatusLabel(p.status)} tone={payoutStatusTone(p.status)} />
              </View>
              <ThemedText style={styles.rowSub} themeColor="textSecondary">
                {payoutDescription(p)}
              </ThemedText>
              <ThemedText
                style={[
                  styles.rowSub,
                  p.status === "FAILED" ? { color: theme.error } : null,
                ]}
                themeColor={p.status === "FAILED" ? undefined : "textSecondary"}
              >
                {payoutStatusDetail(p)}
              </ThemedText>
            </View>
          </View>
        )}
      />
    );
  }

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        {header}
        {!loading && !loadError && currency ? tabBar : null}
        {body}
      </SafeAreaView>
      {prompt ? <ReasonSheet prompt={prompt} onClose={() => setPrompt(null)} /> : null}
    </ThemedView>
  );
}

// ── pieces ──────────────────────────────────────────────────────────────────

function Stat({ label, value }: { label: string; value: number }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText style={styles.statValue}>{value}</ThemedText>
      <ThemedText style={styles.statLabel} themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

interface TypeRow {
  id: string;
  name: string;
  price: number;
  active: boolean;
  sold: number;
  total: number;
  left: number;
  checkedIn: number | null;
  refunded: number | null;
  gross: number | null;
}

function rowFromBreakdown(t: TypeSales): TypeRow {
  return {
    id: t.ticketTypeId,
    name: t.name,
    price: t.priceAmount,
    active: t.active,
    sold: t.quantitySold,
    total: t.quantityTotal,
    left: Math.max(0, t.quantityAvailable),
    checkedIn: t.checkedIn ?? null,
    refunded: t.refunded ?? null,
    gross: t.grossRevenue ?? null,
  };
}

function rowFromType(t: TicketType): TypeRow {
  return {
    id: t.id,
    name: t.name,
    price: t.priceAmount,
    active: t.active,
    sold: t.quantitySold,
    total: t.quantityTotal,
    left: Math.max(0, t.quantityAvailable),
    checkedIn: null,
    refunded: null,
    gross: null,
  };
}

function dayLabel(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  return Number.isNaN(d.getTime())
    ? date
    : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

function TicketTypeRow({ row, currency }: { row: TypeRow; currency: string | null }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const pct = row.total > 0 ? Math.min(1, row.sold / row.total) : 0;
  const extras = [
    row.checkedIn != null ? `${row.checkedIn} checked in` : null,
    row.refunded ? `${row.refunded} refunded` : null,
    row.gross != null && row.gross > 0 ? `${money(row.gross, currency)} sales` : null,
  ].filter(Boolean);
  return (
    <View
      style={styles.typeRow}
      accessible
      accessibilityLabel={`${row.name}: ${row.sold} of ${row.total} sold, ${row.left} left${row.active ? "" : ", paused"}`}
    >
      <View style={styles.typeHead}>
        <ThemedText style={[styles.rowTitle, styles.rowTitleText]}>{row.name}</ThemedText>
        <ThemedText style={styles.rowSub} themeColor="textSecondary">
          {row.price > 0 ? money(row.price, currency) : "Free"}
        </ThemedText>
      </View>
      <View style={[styles.meter, { backgroundColor: theme.backgroundSelected }]}>
        <View style={[styles.meterFill, { width: `${Math.round(pct * 100)}%`, backgroundColor: theme.brand }]} />
      </View>
      <ThemedText style={styles.rowSub} themeColor="textSecondary">
        {row.sold} of {row.total} sold · {row.left} left{row.active ? "" : " · paused"}
      </ThemedText>
      {extras.length ? (
        <ThemedText style={styles.rowSub} themeColor="textSecondary">
          {extras.join(" · ")}
        </ThemedText>
      ) : null}
    </View>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={[styles.card, { borderColor: theme.border, backgroundColor: theme.background }]}>
      <ThemedText style={styles.cardTitle} accessibilityRole="header">
        {title}
      </ThemedText>
      {children}
    </View>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  headerCopy: { flex: 1, minWidth: 0 },
  headerTitle: { fontSize: 17, fontWeight: "700" },
  headerSub: { fontSize: 13, lineHeight: 18 },
  tabBarWrap: { borderBottomWidth: StyleSheet.hairlineWidth },
  tabBar: { flexDirection: "row", flexGrow: 1 },
  tab: {
    flexGrow: 1,
    alignItems: "center",
    minHeight: 48,
    justifyContent: "flex-end",
    paddingTop: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  tabLabelRow: { flexDirection: "row", alignItems: "center", gap: 4, paddingBottom: Spacing.two },
  tabLabel: { fontSize: 14, lineHeight: 20, fontWeight: "500" },
  tabBadge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center" },
  tabBadgeText: { color: theme.textOnBrand, fontSize: 11, lineHeight: 14, fontWeight: "800" },
  tabLine: { height: 2, width: 32, borderRadius: 1 },
  content: { padding: Spacing.three, gap: Spacing.three },
  listContent: { paddingBottom: Spacing.six },
  emptyContent: { flexGrow: 1 },
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: BorderRadius.lg,
  },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 19, fontWeight: "700" },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  stat: { flexGrow: 1, flexBasis: "45%", borderRadius: BorderRadius.lg, padding: Spacing.three, gap: 2 },
  statValue: { fontSize: 22, lineHeight: 28, fontWeight: "800" },
  statLabel: { fontSize: 13, lineHeight: 18 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: BorderRadius.lg, padding: Spacing.three, gap: Spacing.two },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  cardText: { fontSize: 14, lineHeight: 20 },
  bigMoney: { fontSize: 28, lineHeight: 34, fontWeight: "800" },
  linkBtn: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  accountChips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  accountChip: {
    maxWidth: "100%",
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    justifyContent: "center",
  },
  accountChipText: { fontSize: 13, fontWeight: "600" },
  link: { fontSize: 14, fontWeight: "700" },
  sectionLabel: { fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  refundRow: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowMain: { flex: 1, minWidth: 0, gap: 2 },
  rowTitleLine: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: Spacing.two },
  rowTitleText: { flexShrink: 1 },
  typeRow: { gap: 4, paddingVertical: Spacing.one },
  typeHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: Spacing.two },
  meter: { height: 6, borderRadius: 3, overflow: "hidden" },
  meterFill: { height: 6, borderRadius: 3 },
  rowTitle: { fontSize: 15, fontWeight: "700" },
  rowSub: { fontSize: 13, lineHeight: 18 },
  reason: { fontSize: 14, lineHeight: 20, fontStyle: "italic" },
  smallBtn: {
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  smallBtnText: { fontSize: 13, fontWeight: "700" },
  decisionRow: { flexDirection: "row", gap: Spacing.two, marginTop: Spacing.two },
  decisionBtn: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: Spacing.two,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: { paddingVertical: Spacing.four },
});
