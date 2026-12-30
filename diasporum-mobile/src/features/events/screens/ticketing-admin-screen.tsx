/**
 * TicketingAdminScreen — platform-admin console for event ticket money
 * (route: /(app)/events/admin). Shown only to platform admins; every call is
 * enforced server-side (403 PLATFORM_ADMIN_REQUIRED).
 *
 * - Payouts: the open queue (requested, on hold, approved/processing) or a
 *   closed status. Each payout shows the amount, breakdown, event and the
 *   destination account's full details for the manual transfer; actions follow
 *   the status (approve / hold / release / reject → mark as paid with a
 *   transfer reference / mark as failed). Reasons are shown to organisers.
 * - Refunds: what must be paid to buyers by hand, because the provider has no
 *   refunds or the buyer's bank returned one. Recording the transfer settles it.
 * - Payout accounts: verify or reject (with a note) new accounts.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ApiError } from "@/core/api/api-error";
import { safeBack } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ChoiceChip } from "@/shared/components/form-controls";
import { RowSkeleton, StateView } from "@/shared/components/screen-states";

import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { ReasonSheet, type ReasonPrompt } from "../components/reason-sheet";
import { StatusChip } from "../components/ticket-ui";
import { createEventApi } from "../services/event-api";
import { createTicketingAdminApi } from "../services/ticketing-admin-api";
import type { ManualRefund, OrganiserPayout, PayoutAccount } from "../types/ticket-types";
import { verificationLabel, verificationTone } from "../utils/payout-accounts";
import {
  ACCOUNT_FILTERS,
  ACTION_LABELS,
  accountDetailRows,
  adminErrorMessage,
  manualRefundReason,
  PAYOUT_FILTERS,
  payoutActions,
  payoutBreakdown,
  type PayoutAction,
} from "../utils/ticketing-admin";
import { money, payoutStatusLabel, payoutStatusTone } from "../utils/ticket-sales";
import { appAlert } from "@/shared/components/alert-host";

type Tab = "payouts" | "refunds" | "accounts";

const TAB_LABEL: Record<Tab, string> = { payouts: "Payouts", refunds: "Refunds", accounts: "Accounts" };

function date(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export default function TicketingAdminScreen() {
  
  const theme = useTheme();
  const router = useRouter();
  const { apiClient } = useSession();
  const api = useMemo(() => createTicketingAdminApi(apiClient), [apiClient]);
  const eventApi = useMemo(() => createEventApi(apiClient), [apiClient]);

  const [tab, setTab] = useState<Tab>("payouts");
  const [payoutFilter, setPayoutFilter] = useState("open");
  const [accountFilter, setAccountFilter] = useState("pending");
  const [payouts, setPayouts] = useState<OrganiserPayout[]>([]);
  const [accounts, setAccounts] = useState<PayoutAccount[]>([]);
  const [refunds, setRefunds] = useState<ManualRefund[]>([]);
  const [eventTitles, setEventTitles] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<{ message: string; forbidden: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<ReasonPrompt | null>(null);

  const payoutStatus = PAYOUT_FILTERS.find((f) => f.key === payoutFilter)?.status;

  const load = useCallback(async () => {
    try {
      // All accounts in one call: the Accounts tab filters them, and payouts
      // need their destination's details for the transfer.
      const [p, a, r] = await Promise.all([api.payouts(payoutStatus), api.accounts(), api.manualRefunds()]);
      setPayouts(p.items);
      setAccounts(a.items);
      setRefunds(r.items);
      setError(null);
    } catch (err) {
      const forbidden = ApiError.isApiError(err) && err.httpStatus === 403;
      setError({
        forbidden,
        message: forbidden ? "This area is only for Diasporum admins." : adminErrorMessage(err, "Check your connection and try again."),
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, payoutStatus]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  // Event titles are a convenience — fetched best-effort per event.
  useEffect(() => {
    const missing = [...new Set(payouts.map((p) => p.eventId))].filter((id) => !(id in eventTitles));
    if (!missing.length) return;
    let cancelled = false;
    void Promise.all(
      missing.map((id) =>
        eventApi
          .eventDetail(id)
          .then((d) => [id, d.event.title] as const)
          .catch(() => [id, ""] as const),
      ),
    ).then((pairs) => {
      if (!cancelled) setEventTitles((prev) => ({ ...prev, ...Object.fromEntries(pairs) }));
    });
    return () => {
      cancelled = true;
    };
  }, [payouts, eventApi, eventTitles]);

  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const accountStatus = ACCOUNT_FILTERS.find((f) => f.key === accountFilter)?.status;
  const shownAccounts = accounts.filter((a) => !accountStatus || a.verificationStatus === accountStatus);
  const toVerify = accounts.filter((a) => a.verificationStatus === "PENDING").length;

  const replacePayout = (next: OrganiserPayout) =>
    setPayouts((prev) =>
      prev
        .map((p) => (p.id === next.id ? next : p))
        // In the open queue, a payout that left it disappears.
        .filter((p) => payoutStatus || ["PENDING", "ON_HOLD", "PROCESSING"].includes(p.status)),
    );

  const run = async (id: string, call: () => Promise<OrganiserPayout>) => {
    setBusy(id);
    try {
      replacePayout(await call());
    } catch (err) {
      appAlert("Couldn't update payout", adminErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const act = (p: OrganiserPayout, action: PayoutAction) => {
    const amount = money(p.netPayoutAmount, p.currencyCode);
    switch (action) {
      case "approve":
        appAlert("Approve payout?", `${amount} will move to processing. Send the transfer, then mark it as paid.`, [
          { text: "Cancel", style: "cancel" },
          { text: "Approve", onPress: () => void run(p.id, () => api.approvePayout(p.id)) },
        ]);
        return;
      case "hold":
        void run(p.id, () => api.holdPayout(p.id));
        return;
      case "release":
        void run(p.id, () => api.releasePayout(p.id));
        return;
      case "complete":
        setPrompt({
          title: `Mark ${amount} as paid`,
          label: "Transfer reference",
          placeholder: "Bank or mobile-money reference",
          confirmLabel: "Mark as paid",
          required: true,
          singleLine: true,
          maxLength: 200,
          onSubmit: async (ref) => {
            try {
              replacePayout(await api.completePayout(p.id, ref));
              return null;
            } catch (err) {
              return adminErrorMessage(err);
            }
          },
        });
        return;
      case "reject":
      case "fail":
        setPrompt({
          title: action === "reject" ? "Reject payout" : "Mark transfer as failed",
          label: "Reason (shown to the organiser)",
          confirmLabel: ACTION_LABELS[action],
          required: true,
          onSubmit: async (reason) => {
            try {
              replacePayout(await (action === "reject" ? api.rejectPayout(p.id, reason) : api.failPayout(p.id, reason)));
              return null;
            } catch (err) {
              return adminErrorMessage(err);
            }
          },
        });
    }
  };

  const payRefund = (r: ManualRefund) =>
    setPrompt({
      title: `Mark ${money(r.refundAmount, r.currencyCode)} as paid`,
      description: "Only do this after you have sent the money to the buyer. They are told it is on its way.",
      label: "Transfer reference",
      placeholder: "Bank or mobile-money reference",
      confirmLabel: "Mark as paid",
      required: true,
      singleLine: true,
      maxLength: 200,
      onSubmit: async (ref) => {
        try {
          await api.completeManualRefund(r.id, ref);
          setRefunds((prev) => prev.filter((x) => x.id !== r.id));
          return null;
        } catch (err) {
          return adminErrorMessage(err);
        }
      },
    });

  const verify = (a: PayoutAccount) =>
    setPrompt({
      title: "Verify payout account",
      label: "Note (optional)",
      confirmLabel: "Verify account",
      required: false,
      onSubmit: async (notes) => {
        try {
          const next = await api.verifyAccount(a.id, notes || undefined);
          setAccounts((prev) => prev.map((x) => (x.id === a.id ? { ...x, ...next } : x)));
          return null;
        } catch (err) {
          return adminErrorMessage(err);
        }
      },
    });

  const reject = (a: PayoutAccount) =>
    setPrompt({
      title: "Reject payout account",
      label: "Reason (shown to the organiser)",
      confirmLabel: "Reject account",
      required: true,
      onSubmit: async (notes) => {
        try {
          const next = await api.rejectAccount(a.id, notes);
          setAccounts((prev) => prev.map((x) => (x.id === a.id ? { ...x, ...next } : x)));
          return null;
        } catch (err) {
          return adminErrorMessage(err);
        }
      },
    });

  // ── render ────────────────────────────────────────────────────────────────

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void load();
      }}
      tintColor={theme.brand}
    />
  );

  let body: React.ReactNode;
  if (loading) {
    body = <RowSkeleton rows={4} avatarSize={36} label="Loading admin queue" />;
  } else if (error) {
    body = error.forbidden ? (
      <StateView icon="lock-closed-outline" title="Admins only" body={error.message} />
    ) : (
      <StateView
        icon="cloud-offline-outline"
        tone="error"
        title="Couldn't load the queue"
        body={error.message}
        actionLabel="Try again"
        actionIcon="refresh"
        onAction={() => {
          setLoading(true);
          void load();
        }}
      />
    );
  } else if (tab === "payouts") {
    body = (
      <FlatList
        data={payouts}
        keyExtractor={(p) => p.id}
        refreshControl={refreshControl}
        contentContainerStyle={payouts.length ? styles.list : styles.emptyList}
        ListHeaderComponent={
          <Filters
            items={PAYOUT_FILTERS}
            value={payoutFilter}
            onChange={(k) => {
              setLoading(true);
              setPayoutFilter(k);
            }}
          />
        }
        ListEmptyComponent={
          <StateView
            icon="checkmark-done-outline"
            title={payoutFilter === "open" ? "No payouts waiting" : "Nothing here"}
            body={payoutFilter === "open" ? "Requested payouts show up here for approval." : undefined}
          />
        }
        renderItem={({ item: p }) => {
          const account = accountById.get(p.payoutAccountId);
          const actions = payoutActions(p.status);
          return (
            <View style={[styles.card, { borderColor: theme.border }]}>
              <View style={styles.titleRow}>
                <ThemedText style={styles.amount}>{money(p.netPayoutAmount, p.currencyCode)}</ThemedText>
                <StatusChip label={payoutStatusLabel(p.status)} tone={payoutStatusTone(p.status)} />
              </View>
              <Pressable
                onPress={() => router.push(`/(app)/events/${p.eventId}` as never)}
                accessibilityRole="link"
                accessibilityLabel={`Open event ${eventTitles[p.eventId] || ""}`.trim()}
              >
                <ThemedText style={[styles.event, { color: theme.brand }]} numberOfLines={2}>
                  {eventTitles[p.eventId] || "Open event"}
                </ThemedText>
              </Pressable>
              <ThemedText style={styles.sub} themeColor="textSecondary">
                {`Sales ${money(p.grossRevenue, p.currencyCode)} · fees ${money(p.totalPlatformFees, p.currencyCode)} · refunds ${money(p.totalRefundsDeducted, p.currencyCode)}`}
              </ThemedText>
              <ThemedText style={styles.sub} themeColor="textSecondary">
                {`${payoutBreakdown(p)} · requested ${date(p.createdAt)}`}
              </ThemedText>
              {p.transferReference ? (
                <ThemedText style={styles.sub}>Reference: {p.transferReference}</ThemedText>
              ) : null}
              {p.failureReason ? (
                <ThemedText style={[styles.sub, { color: theme.error }]}>{p.failureReason}</ThemedText>
              ) : null}
              {account ? <AccountDetails account={account} /> : null}
              {actions.length ? (
                <View style={styles.actions}>
                  {busy === p.id ? (
                    <ActivityIndicator color={theme.textSecondary} />
                  ) : (
                    actions.map((a) => (
                      <ActionButton
                        key={a}
                        label={ACTION_LABELS[a]}
                        primary={a === "approve" || a === "complete"}
                        danger={a === "reject" || a === "fail"}
                        onPress={() => act(p, a)}
                      />
                    ))
                  )}
                </View>
              ) : null}
            </View>
          );
        }}
      />
    );
  } else if (tab === "refunds") {
    body = (
      <FlatList
        data={refunds}
        keyExtractor={(r) => r.id}
        refreshControl={refreshControl}
        contentContainerStyle={refunds.length ? styles.list : styles.emptyList}
        ListEmptyComponent={
          <StateView
            icon="checkmark-done-outline"
            title="No refunds to pay"
            body="Refunds the payment provider can't send show up here."
          />
        }
        renderItem={({ item: r }) => (
          <View style={[styles.card, { borderColor: theme.border }]}>
            <ThemedText style={styles.amount}>{money(r.refundAmount, r.currencyCode)}</ThemedText>
            <Pressable
              onPress={() => router.push(`/(app)/events/${r.eventId}` as never)}
              accessibilityRole="link"
              accessibilityLabel={`Open event ${r.eventTitle}`}
            >
              <ThemedText style={[styles.event, { color: theme.brand }]} numberOfLines={2}>
                {r.eventTitle}
              </ThemedText>
            </Pressable>
            <ThemedText style={styles.sub}>{manualRefundReason(r)}</ThemedText>
            <DetailRows
              rows={[
                ["Buyer", r.buyerName ?? "Account deleted"],
                ...(r.buyerEmail ? [["Email", r.buyerEmail] as [string, string]] : []),
                ["Order", r.orderNumber],
                ["Requested", date(r.createdAt)],
              ]}
            />
            <View style={styles.actions}>
              <ActionButton label="Mark as paid" primary onPress={() => payRefund(r)} />
            </View>
          </View>
        )}
      />
    );
  } else {
    body = (
      <FlatList
        data={shownAccounts}
        keyExtractor={(a) => a.id}
        refreshControl={refreshControl}
        contentContainerStyle={shownAccounts.length ? styles.list : styles.emptyList}
        ListHeaderComponent={<Filters items={ACCOUNT_FILTERS} value={accountFilter} onChange={setAccountFilter} />}
        ListEmptyComponent={
          <StateView
            icon="checkmark-done-outline"
            title={accountFilter === "pending" ? "No accounts to verify" : "Nothing here"}
          />
        }
        renderItem={({ item: a }) => (
          <View style={[styles.card, { borderColor: theme.border }]}>
            <View style={styles.titleRow}>
              <ThemedText style={styles.holder}>
                {a.accountHolderName ?? "Payout account"}
              </ThemedText>
              <StatusChip label={verificationLabel(a.verificationStatus)} tone={verificationTone(a.verificationStatus)} />
            </View>
            <ThemedText style={styles.sub} themeColor="textSecondary">
              {[a.businessAccountId ? "Business account" : "Personal", `added ${date(a.createdAt)}`].join(" · ")}
            </ThemedText>
            <AccountDetails account={a} />
            {a.verificationNotes ? (
              <ThemedText style={styles.sub} themeColor="textSecondary">
                Note: {a.verificationNotes}
              </ThemedText>
            ) : null}
            <View style={styles.actions}>
              {a.verificationStatus !== "VERIFIED" ? (
                <ActionButton label="Verify" primary onPress={() => verify(a)} />
              ) : null}
              {a.verificationStatus !== "REJECTED" ? (
                <ActionButton label="Reject" danger onPress={() => reject(a)} />
              ) : null}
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
            <ThemedText style={styles.headerTitle}>Ticketing admin</ThemedText>
            <ThemedText style={styles.headerSub} themeColor="textSecondary">
              Payouts, refunds and payout accounts
            </ThemedText>
          </View>
        </View>
        {!error ? (
          <View style={[styles.tabBar, { borderBottomColor: theme.border }]} accessibilityRole="tablist">
            {(["payouts", "refunds", "accounts"] as const).map((t) => {
              const active = tab === t;
              const label = TAB_LABEL[t];
              const count = t === "accounts" ? toVerify : t === "refunds" ? refunds.length : 0;
              return (
                <Pressable
                  key={t}
                  onPress={() => setTab(t)}
                  style={styles.tab}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={count ? `${label}, ${count} ${t === "refunds" ? "to pay" : "to verify"}` : label}
                >
                  <ThemedText
                    style={[styles.tabLabel, active && { color: theme.brand, fontWeight: "700" }]}
                    themeColor={active ? undefined : "textSecondary"}
                  >
                    {count ? `${label} (${count})` : label}
                  </ThemedText>
                  <View style={[styles.tabLine, active && { backgroundColor: theme.brand }]} />
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {body}
      </SafeAreaView>
      {prompt ? <ReasonSheet prompt={prompt} onClose={() => setPrompt(null)} /> : null}
    </ThemedView>
  );
}

function Filters({
  items,
  value,
  onChange,
}: {
  items: { key: string; label: string }[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <View style={styles.filters}>
      {items.map((f) => (
        <ChoiceChip key={f.key} label={f.label} selected={value === f.key} onPress={() => onChange(f.key)} />
      ))}
    </View>
  );
}

function AccountDetails({ account }: { account: PayoutAccount }) {
  return <DetailRows rows={accountDetailRows(account)} />;
}

function DetailRows({ rows }: { rows: [string, string][] }) {
  const theme = useTheme();
  return (
    <View style={[styles.details, { backgroundColor: theme.backgroundElement }]}>
      {rows.map(([label, value]) => (
        <View key={label} style={styles.detailRow}>
          <ThemedText style={styles.detailLabel} themeColor="textSecondary">
            {label}
          </ThemedText>
          <ThemedText style={styles.detailValue} selectable>
            {value}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  primary,
  danger,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  danger?: boolean;
}) {
  
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionBtn,
        primary
          ? { backgroundColor: theme.brand, borderColor: theme.brand }
          : { borderColor: theme.border },
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <ThemedText
        style={[
          styles.actionText,
          { color: primary ? theme.textOnBrand : danger ? theme.error : theme.text },
        ]}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
  tabBar: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, alignItems: "center", minHeight: 48, justifyContent: "flex-end", paddingTop: Spacing.two, paddingHorizontal: Spacing.two },
  tabLabel: { fontSize: 14, lineHeight: 20, fontWeight: "500", paddingBottom: Spacing.two, textAlign: "center" },
  tabLine: { height: 2, width: 40, borderRadius: 1 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two, paddingBottom: Spacing.one },
  list: { padding: Spacing.three, gap: Spacing.three, paddingBottom: Spacing.six },
  emptyList: { flexGrow: 1, padding: Spacing.three },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: BorderRadius.lg, padding: Spacing.three, gap: 4 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: Spacing.two },
  amount: { fontSize: 22, lineHeight: 28, fontWeight: "800" },
  holder: { fontSize: 16, lineHeight: 22, fontWeight: "700", flexShrink: 1 },
  event: { fontSize: 14, lineHeight: 20, fontWeight: "700", minHeight: 44, textAlignVertical: "center" },
  sub: { fontSize: 13, lineHeight: 18 },
  details: { borderRadius: BorderRadius.md, padding: Spacing.three, gap: 4, marginTop: Spacing.two },
  detailRow: { flexDirection: "row", flexWrap: "wrap", columnGap: Spacing.two, rowGap: 2 },
  detailLabel: { minWidth: 104, fontSize: 13, lineHeight: 18 },
  detailValue: { flexGrow: 1, flexShrink: 1, flexBasis: 150, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two, marginTop: Spacing.two },
  actionBtn: {
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { fontSize: 13, lineHeight: 18, fontWeight: "700", textAlign: "center" },
  pressed: { opacity: 0.7 },
});
