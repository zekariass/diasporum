/**
 * LeadPurchaseCard — the provider's lead-unlock panel on a job.
 *
 * All terms come from the server: the quote (price, purchased state, credit
 * balance, eligibility) is fetched on mount and on every focus, so the state
 * is correct after a restart, a refresh or a trip to billing to add credits.
 * Contact details are rendered only from the server's LeadAccess response,
 * which the backend fills only for an active, contact-unlocked grant.
 */
import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ApiError } from "@/core/api/api-error";
import { useSession } from "@/core/session/session-provider";
import { createMessagingApi } from "@/features/messaging/services/messaging-api";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { createServiceMarketplaceApi } from "../services/service-marketplace-api";
import type {
  LeadAccess,
  LeadQuote,
  ServiceProvider,
} from "../types/service-marketplace-types";
import {
  balanceAfterPurchase,
  creditBalanceLabel,
  formatContactAddress,
  formatLeadPrice,
  leadPurchaseError,
  leadPurchaseState,
  leadReasonMessage,
} from "../utils/lead-purchase";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

export function LeadPurchaseCard({
  requestId,
  customerUserId,
  customerDisplayName,
  provider,
}: {
  requestId: string;
  customerUserId: string;
  customerDisplayName: string;
  provider: ServiceProvider;
}) {
  const theme = useTheme();
  const router = useRouter();
  const { apiClient } = useSession();
  const api = useMemo(() => createServiceMarketplaceApi(apiClient), [apiClient]);
  const messaging = useMemo(() => createMessagingApi(apiClient), [apiClient]);

  const [quote, setQuote] = useState<LeadQuote | null>(null);
  const [lead, setLead] = useState<LeadAccess | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [justUnlocked, setJustUnlocked] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const next = await api.leadQuote(requestId, provider.id);
      setQuote(next);
      setLead(next.purchased ? await api.requestLead(requestId, provider.id) : null);
    } catch (cause) {
      setLoadError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not load the lead details.",
      );
    } finally {
      setLoading(false);
    }
  }, [api, provider.id, requestId]);

  // Re-fetch whenever the screen regains focus (e.g. back from adding credits).
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function unlock(enableChat: boolean, unlockContactDetails: boolean) {
    if (acting) return;
    setActing(true);
    setActionError(null);
    try {
      const granted = await api.accessLead(
        requestId,
        provider.id,
        enableChat,
        unlockContactDetails,
      );
      setLead(granted);
      setJustUnlocked(!quote?.purchased);
      setConfirming(false);
      await load();
    } catch (cause) {
      setActionError(leadPurchaseError(cause).message);
      setConfirming(false);
      // Refresh so the panel reflects the real balance/eligibility.
      await load();
    } finally {
      setActing(false);
    }
  }

  async function openChat() {
    if (acting) return;
    setActing(true);
    setActionError(null);
    try {
      const conversation = await messaging.createConversation({
        contextType: "SERVICE_REQUEST",
        contextId: requestId,
        recipientUserId: customerUserId,
        ...(provider.businessAccountId
          ? { actingBusinessAccountId: provider.businessAccountId }
          : {}),
      });
      router.push(`/(app)/messages/${conversation.id}` as never);
    } catch (cause) {
      setActionError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not open the conversation.",
      );
    } finally {
      setActing(false);
    }
  }

  const card = [
    styles.card,
    { backgroundColor: theme.backgroundElement, borderColor: theme.border },
  ];

  if (loading && !quote) {
    return (
      <View style={card}>
        <ActivityIndicator
          color={theme.primary}
          accessibilityLabel="Loading lead details"
        />
      </View>
    );
  }
  if (!quote) {
    return (
      <View style={card}>
        <Notice tone="error" icon="alert-circle-outline" text={loadError ?? "Could not load the lead details."} />
        <PrimaryButton label="Try again" variant="secondary" onPress={() => void load()} />
      </View>
    );
  }

  const state = leadPurchaseState(quote);
  const price = formatLeadPrice(quote.price, quote.currency);
  const balance = creditBalanceLabel(quote);

  return (
    <View style={card} testID="lead-purchase-card">
      <View style={styles.headerRow}>
        <View style={[styles.iconDisc, { backgroundColor: theme.primarySurface }]}>
          <Ionicons
            name={state === "purchased" ? "lock-open-outline" : "key-outline"}
            size={20}
            color={theme.primary}
          />
        </View>
        <View style={styles.flex}>
          <ThemedText type="smallBold">
            {state === "purchased" ? "Lead unlocked" : "Unlock this lead"}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {state === "purchased"
              ? `You can contact ${customerDisplayName} directly.`
              : `Get ${customerDisplayName}'s contact details and message them.`}
          </ThemedText>
        </View>
        {state !== "purchased" ? (
          <View
            style={[
              styles.pricePill,
              { backgroundColor: quote.free ? theme.successSurface : theme.primarySurface },
            ]}
          >
            <ThemedText
              type="smallBold"
              style={{ color: quote.free ? theme.success : theme.primary }}
              accessibilityLabel={`Lead price ${price}`}
            >
              {price}
            </ThemedText>
          </View>
        ) : null}
      </View>

      {justUnlocked && state === "purchased" ? (
        <Notice
          tone="success"
          icon="checkmark-circle-outline"
          text={
            quote.free
              ? "Lead unlocked. The customer's contact details are below."
              : `Purchase complete — ${formatLeadPrice(quote.price, quote.currency)} lead unlocked. The customer's contact details are below.`
          }
        />
      ) : null}
      {actionError ? (
        <Notice tone="error" icon="alert-circle-outline" text={actionError} />
      ) : null}

      {state === "purchased" && lead ? (
        <PurchasedDetails
          lead={lead}
          acting={acting}
          onOpenChat={() => void openChat()}
          onUpgrade={(chat, contact) => void unlock(chat, contact)}
        />
      ) : null}

      {state === "free" ? (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            Leads are free right now — no payment or credit is used.
          </ThemedText>
          <PrimaryButton
            label="Unlock lead for free"
            loading={acting}
            onPress={() => void unlock(true, true)}
          />
        </>
      ) : null}

      {state === "paid" ? (
        <>
          {balance ? <BalanceRow label={balance} /> : null}
          <PrimaryButton
            label={`Unlock for ${price}`}
            loading={acting}
            onPress={() => setConfirming(true)}
          />
          <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
            You’re charged once per job. Chat and contact details are both included.
          </ThemedText>
        </>
      ) : null}

      {state === "insufficient" ? (
        <>
          <Notice
            tone="warning"
            icon="wallet-outline"
            text={leadReasonMessage("INSUFFICIENT_LEAD_CREDITS")}
          />
          {quote.billedToBusiness ? (
            <ThemedText type="small" themeColor="textSecondary">
              Leads for {provider.displayName} are billed to its business
              account. Ask the account owner to add lead credits, then check
              again.
            </ThemedText>
          ) : (
            <PrimaryButton
              label="Get lead credits"
              onPress={() => router.push("/(app)/billing/plans" as never)}
            />
          )}
          <PrimaryButton
            label="I've added credits — check again"
            variant="ghost"
            loading={loading && !acting}
            onPress={() => {
              setActionError(null);
              void load();
            }}
          />
        </>
      ) : null}

      {state === "unavailable" || state === "revoked" ? (
        <Notice
          tone={state === "revoked" ? "error" : "neutral"}
          icon="information-circle-outline"
          text={leadReasonMessage(quote.reason)}
        />
      ) : null}

      <Sheet
        visible={confirming}
        title="Confirm lead purchase"
        onClose={() => (acting ? undefined : setConfirming(false))}
        footer={
          <View style={styles.sheetActions}>
            <PrimaryButton
              label={`Pay ${price} and unlock`}
              loading={acting}
              onPress={() => void unlock(true, true)}
            />
            <PrimaryButton
              label="Cancel"
              variant="ghost"
              disabled={acting}
              onPress={() => setConfirming(false)}
            />
          </View>
        }
      >
        <View style={styles.sheetBody}>
          <SummaryRow label="Lead price" value={price} strong />
          <SummaryRow label="Unlocks" value="Contact details + chat" />
          {balance ? <SummaryRow label="Your balance" value={balance} /> : null}
          {balanceAfterPurchase(quote) ? (
            <SummaryRow label="After purchase" value={balanceAfterPurchase(quote)!} />
          ) : null}
          <ThemedText type="small" themeColor="textSecondary">
            One lead credit is used from your{" "}
            {quote.billedToBusiness ? "business account" : "account"}. You
            won’t be charged again for this job, and nothing is charged if the
            purchase fails. DIASPORUM doesn’t book or guarantee work — agree
            scope and payment with the customer directly.
          </ThemedText>
        </View>
      </Sheet>
    </View>
  );
}

function PurchasedDetails({
  lead,
  acting,
  onOpenChat,
  onUpgrade,
}: {
  lead: LeadAccess;
  acting: boolean;
  onOpenChat: () => void;
  onUpgrade: (chat: boolean, contact: boolean) => void;
}) {
  const theme = useTheme();
  const address = lead.contactDetailsUnlocked ? lead.contactAddress : null;
  return (
    <View style={styles.details}>
      {lead.contactDetailsUnlocked ? (
        <View style={[styles.contactBox, { borderColor: theme.border, backgroundColor: theme.background }]}>
          <ThemedText type="small" themeColor="textSecondary">
            Job address
          </ThemedText>
          <View style={styles.row}>
            <Ionicons name="location-outline" size={18} color={theme.primary} />
            <ThemedText type="smallBold" style={styles.flex} selectable>
              {address
                ? formatContactAddress(address)
                : "The customer didn't attach a street address. Use chat to arrange the details."}
            </ThemedText>
          </View>
        </View>
      ) : (
        <PrimaryButton
          label="Add contact details (no extra charge)"
          variant="secondary"
          loading={acting}
          onPress={() => onUpgrade(false, true)}
        />
      )}
      {lead.chatEnabled ? (
        <PrimaryButton label="Message customer" loading={acting} onPress={onOpenChat} />
      ) : (
        <PrimaryButton
          label="Add chat (no extra charge)"
          variant="secondary"
          loading={acting}
          onPress={() => onUpgrade(true, false)}
        />
      )}
      <ThemedText type="small" themeColor="textSecondary">
        Unlocked {new Date(lead.accessedAt).toLocaleDateString()} ·{" "}
        {lead.leadPrice > 0
          ? `paid ${formatLeadPrice(lead.leadPrice, lead.leadCurrency)}`
          : "free lead"}
      </ThemedText>
    </View>
  );
}

function BalanceRow({ label }: { label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <Ionicons name="wallet-outline" size={16} color={theme.textSecondary} />
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

function SummaryRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.summaryRow}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type={strong ? "subtitle" : "smallBold"}>{value}</ThemedText>
    </View>
  );
}

function Notice({
  tone,
  icon,
  text,
}: {
  tone: "success" | "warning" | "error" | "neutral";
  icon: IconName;
  text: string;
}) {
  const theme = useTheme();
  const palette = {
    success: { bg: theme.successSurface, fg: theme.success },
    warning: { bg: theme.warningSurface, fg: theme.warning },
    error: { bg: theme.errorSurface, fg: theme.error },
    neutral: { bg: theme.background, fg: theme.textSecondary },
  }[tone];
  return (
    <View
      accessibilityRole={tone === "error" ? "alert" : undefined}
      style={[styles.notice, { backgroundColor: palette.bg }]}
    >
      <Ionicons name={icon} size={18} color={palette.fg} />
      <ThemedText type="small" style={[styles.flex, { color: tone === "neutral" ? theme.text : palette.fg }]}>
        {text}
      </ThemedText>
    </View>
  );
}

/** Small status pill used by the purchased-leads history rows. */
export function LeadStatusPill({ label, tone }: { label: string; tone: "success" | "error" | "neutral" }) {
  const theme = useTheme();
  const colors = {
    success: { bg: theme.successSurface, fg: theme.success },
    error: { bg: theme.errorSurface, fg: theme.error },
    neutral: { bg: theme.backgroundSelected, fg: theme.textSecondary },
  }[tone];
  return (
    <View style={[styles.statusPill, { backgroundColor: colors.bg }]}>
      <ThemedText type="small" style={{ color: colors.fg, fontWeight: "700", fontSize: 11 }}>
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  headerRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  iconDisc: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  flex: { flex: 1 },
  pricePill: {
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: Spacing.one,
    borderRadius: BorderRadius.full,
  },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  center: { textAlign: "center" },
  details: { gap: Spacing.two + 4 },
  contactBox: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.two,
    padding: Spacing.two + 4,
    borderRadius: BorderRadius.md,
  },
  sheetBody: { gap: Spacing.three, paddingVertical: Spacing.two },
  sheetActions: { gap: Spacing.two },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: Spacing.two,
  },
  statusPill: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
  },
});
