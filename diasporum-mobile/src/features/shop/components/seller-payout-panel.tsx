import React from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useTheme } from "@/hooks/use-theme";
import { formatMoney, StatusPill } from "./shop-ui";
import { payoutDestinationLabel, payoutReasonMessage } from "../utils/payment-labels";
import { isManualPayoutMethod, manualPayoutMethods, MANUAL_PAYOUT_PROVIDER } from "../utils/manual-payout";
import { ManualPayoutForm } from "./manual-payout-form";
import { SellerPayoutHistory } from "./seller-payout-history";
import type {
  Earnings, PaymentAccount, PayoutMethod, PayoutSettings, RegisterPayoutAccountInput,
} from "../types/shop-types";

interface Props {
  earnings: Earnings | null;
  settings: PayoutSettings | null;
  /** Provider onboarding state of a connected account, when one exists (requirements due etc.). */
  paymentAccount: PaymentAccount | null;
  busy: boolean;
  /** The shop's market currency, the default for a bank or mobile money payout. */
  shopCurrency?: string | null;
  onAddMethod: (method: PayoutMethod) => void;
  /** Saves a bank / mobile money account on the manual rail; resolves true when it was saved. */
  onAddManual: (input: RegisterPayoutAccountInput) => Promise<boolean>;
  onSetDefault: (accountId: string) => void;
  onRemove: (accountId: string) => void;
}

/**
 * Seller earnings + payout settings. Everything shown comes from the backend: balances are
 * ledger buckets, methods are only those eligible for the seller's verified country, and
 * account eligibility/reasons are computed server-side. No provider or country is hard-coded.
 */
export function SellerPayoutPanel({ earnings, settings, paymentAccount, busy, shopCurrency, onAddMethod,
  onAddManual, onSetDefault, onRemove }: Props) {
  const theme = useTheme();
  const card = { backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 14, gap: 8 } as const;
  const accounts = settings?.accounts ?? [];
  const connectedPending = accounts.find((a) => a.destinationType === "CONNECTED_ACCOUNT"
    && a.onboardingStatus !== "COMPLETE");
  const methods = settings?.availableMethods ?? [];
  // Manual-rail methods need the bank / mobile money details, so they have their own form below.
  const manual = manualPayoutMethods(methods);
  // Offer only methods the seller doesn't already hold an active account for.
  const addable = methods.filter((m) => !isManualPayoutMethod(m)).filter((m) => !accounts.some((a) =>
    a.destinationType === m.destinationType && a.providerKey === m.providerKey
    && (a.currencyCode == null || a.currencyCode === m.currencyCode)));

  return (
    <View style={{ gap: 10 }}>
      {(earnings?.balances ?? []).map((b) => (
        <View key={b.currencyCode} style={card}>
          <ThemedText type="smallBold" style={{ color: theme.text }}>Balance · {b.currencyCode}</ThemedText>
          {([["Available", b.available], ["On hold", b.pending], ["Paying out", b.reserved],
            ["Paid out", b.paidOut]] as const).map(([label, money]) => (
            <View key={label} style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <ThemedText style={{ color: theme.textSecondary }}>{label}</ThemedText>
              <ThemedText type="smallBold"
                style={{ color: money.amountMinor < 0 ? theme.error : theme.text }}>
                {formatMoney(money)}
              </ThemedText>
            </View>
          ))}
          {settings ? (
            <ThemedText type="small" style={{ color: theme.textMuted }}>
              Earnings are held until delivery plus {settings.holdDays} days, then paid out automatically.
            </ThemedText>
          ) : null}
        </View>
      ))}

      {(earnings?.blockedPayouts ?? []).map((p) => (
        <View key={p.id} style={[card, { borderWidth: 1, borderColor: theme.warning }]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Ionicons name="alert-circle" size={16} color={theme.warning} />
            <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }}>
              {formatMoney(p.amount)} waiting to be paid out
            </ThemedText>
          </View>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>{payoutReasonMessage(p.reason)}</ThemedText>
        </View>
      ))}

      {earnings ? <SellerPayoutHistory items={earnings.payoutHistory ?? []} /> : null}

      <View style={card}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Ionicons name="card-outline" size={16} color={theme.textSecondary} />
          <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }}>Payout accounts</ThemedText>
        </View>
        {accounts.length === 0 ? (
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Add a payout account to get paid for your sales.
          </ThemedText>
        ) : accounts.map((a) => (
          <View key={a.id} style={{ gap: 4, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <ThemedText style={{ color: theme.text, flex: 1 }}>
                {a.displayLabel ?? `${a.providerDisplayName} · ${payoutDestinationLabel(a.destinationType)}`}
                {a.currencyCode ? ` · ${a.currencyCode}` : ""}
              </ThemedText>
              <StatusPill status={a.verificationStatus} />
            </View>
            {a.providerKey === MANUAL_PAYOUT_PROVIDER && a.verificationStatus !== "VERIFIED"
              && a.verificationStatus !== "REJECTED" ? (
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                We&apos;re checking these details. Payouts to this account start once it&apos;s verified.
              </ThemedText>
            ) : null}
            {a.isDefault ? (
              <ThemedText type="small" style={{ color: theme.success }}>Default payout account</ThemedText>
            ) : null}
            {!a.eligibleForPayout ? (
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                {payoutReasonMessage(a.ineligibleReason)}
              </ThemedText>
            ) : null}
            <View style={{ flexDirection: "row", gap: 14 }}>
              {!a.isDefault && a.eligibleForPayout ? (
                <Pressable onPress={() => onSetDefault(a.id)} disabled={busy}>
                  <ThemedText type="small" style={{ color: theme.primary }}>Make default</ThemedText>
                </Pressable>
              ) : null}
              <Pressable onPress={() => onRemove(a.id)} disabled={busy}>
                <ThemedText type="small" style={{ color: theme.error }}>Remove</ThemedText>
              </Pressable>
            </View>
          </View>
        ))}
        {connectedPending && paymentAccount?.requirementsDue?.length ? (
          <View style={{ gap: 4 }}>
            {paymentAccount.requirementsDue.slice(0, 4).map((req) => (
              <View key={req} style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                <Ionicons name="alert-circle" size={13} color={theme.warning} />
                <ThemedText type="small" style={{ color: theme.textSecondary, flex: 1 }}>
                  {req.replaceAll("_", " ").replaceAll(".", " › ")}
                </ThemedText>
              </View>
            ))}
          </View>
        ) : null}
        {connectedPending ? (
          <PrimaryButton label="Continue payout setup" variant="secondary" loading={busy}
            onPress={() => {
              const method = settings?.availableMethods.find((m) => m.destinationType === "CONNECTED_ACCOUNT"
                && m.providerKey === connectedPending.providerKey);
              if (method) onAddMethod(method);
            }} />
        ) : null}
      </View>

      {manual.length > 0 ? (
        <ManualPayoutForm methods={methods} shopCurrency={shopCurrency} busy={busy} onSubmit={onAddManual} />
      ) : null}

      {addable.length > 0 ? (
        <View style={card}>
          <ThemedText type="smallBold" style={{ color: theme.text }}>Add a payout method</ThemedText>
          {addable.map((m) => (
            <PrimaryButton key={`${m.destinationType}-${m.providerKey}-${m.currencyCode}`} variant="secondary"
              loading={busy}
              label={`${payoutDestinationLabel(m.destinationType)} · ${m.providerDisplayName} · ${m.currencyCode}`}
              onPress={() => onAddMethod(m)} />
          ))}
        </View>
      ) : settings && accounts.length === 0 && manual.length === 0 ? (
        <View style={card}>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {/* The backend lists no payout method; that can be the seller's country or a provider not
                set up yet, and the app can't tell which — so say what it means, not why. */}
            No payout method is available for your shop yet, so you can&apos;t add a payout account.
            Until you can, buyers won&apos;t be able to order from your shop.
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}
