import React, { useState } from "react";
import { View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useTheme } from "@/hooks/use-theme";
import { Chip } from "./shop-ui";
import { FormInput } from "./shop-forms";
import {
  buildManualPayoutInput,
  emptyManualPayoutDraft,
  MANUAL_DESTINATIONS,
  manualCurrencies,
  manualDestinations,
  withManualDestination,
  type ManualPayoutDraft,
} from "../utils/manual-payout";
import type { PayoutMethod, RegisterPayoutAccountInput } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

interface Props {
  /** The seller's available payout methods; only the manual-rail ones are used. */
  methods: readonly PayoutMethod[];
  /** The shop's market currency: the default when the rail pays out in it. */
  shopCurrency: string | null | undefined;
  busy: boolean;
  /** Resolves true when the account was saved; false (after reporting the problem) when it was not. */
  onSubmit: (input: RegisterPayoutAccountInput) => Promise<boolean>;
}

/**
 * "Bank or mobile money payout": registers the seller's bank account or mobile money wallet on the
 * manual payout rail. Diasporum stores the number encrypted and only shows a masked label back, and
 * a person at Diasporum verifies the account before it is paid. The full number lives only in this
 * form's state while the seller types and is cleared once the account is saved.
 */
export function ManualPayoutForm({ methods, shopCurrency, busy, onSubmit }: Props) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ManualPayoutDraft>(() => emptyManualPayoutDraft(methods, shopCurrency));
  const destinations = manualDestinations(methods);
  if (destinations.length === 0) return null;

  const patch = (change: Partial<ManualPayoutDraft>) => setDraft((d) => ({ ...d, ...change }));
  const currencies = manualCurrencies(methods, draft.destinationType);
  const bank = draft.destinationType === "BANK_ACCOUNT";

  const submit = async () => {
    const built = buildManualPayoutInput(draft, methods);
    if ("error" in built) {
      appAlert("Check the payout details", built.error);
      return;
    }
    if (await onSubmit(built.input)) {
      // The backend keeps the number (encrypted, masked on display); the app must not.
      setDraft(emptyManualPayoutDraft(methods, shopCurrency));
      setOpen(false);
    }
  };

  const card = { backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 14, gap: 8 } as const;
  return (
    <View style={card}>
      <ThemedText type="smallBold" style={{ color: theme.text }}>Bank or mobile money payout</ThemedText>
      {!open ? (
        <>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Get paid straight to a bank account or mobile money wallet. We check the details before the first payout.
          </ThemedText>
          <PrimaryButton label="Add bank or mobile money payout" variant="secondary" disabled={busy}
            onPress={() => setOpen(true)} />
        </>
      ) : (
        <>
          {destinations.length > 1 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {MANUAL_DESTINATIONS.filter((d) => destinations.includes(d.key)).map((d) => (
                <Chip key={d.key} label={d.label} selected={draft.destinationType === d.key}
                  onPress={() => setDraft((current) => withManualDestination(current, d.key, methods, shopCurrency))} />
              ))}
            </View>
          ) : null}
          <FormInput label="Account holder name" accessibilityLabel="Account holder name"
            value={draft.accountHolderName} autoCapitalize="words"
            onChangeText={(accountHolderName) => patch({ accountHolderName })}
            placeholder="Name on the account" />
          {bank ? (
            <>
              <FormInput label="Bank name" accessibilityLabel="Bank name" value={draft.bankName} autoCapitalize="words"
                onChangeText={(bankName) => patch({ bankName })} placeholder="e.g. Commercial Bank" />
              <FormInput label="Account number or IBAN" accessibilityLabel="Account number or IBAN"
                value={draft.accountNumber} autoCapitalize="characters"
                onChangeText={(accountNumber) => patch({ accountNumber })} sensitive
                placeholder="Account number" />
            </>
          ) : (
            <FormInput label="Mobile money number" accessibilityLabel="Mobile money number"
              value={draft.mobileMoneyNumber} keyboardType="phone-pad"
              onChangeText={(mobileMoneyNumber) => patch({ mobileMoneyNumber })} sensitive
              placeholder="+251 911 234 567" />
          )}
          {currencies.length > 1 ? (
            <View style={{ gap: 4 }}>
              <ThemedText type="small" style={{ color: theme.textSecondary }}>Currency</ThemedText>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {currencies.map((code) => (
                  <Chip key={code} label={code} selected={draft.currencyCode === code}
                    onPress={() => patch({ currencyCode: code })} />
                ))}
              </View>
            </View>
          ) : (
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              Paid out in {draft.currencyCode || currencies[0]}
            </ThemedText>
          )}
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            We keep these details encrypted and only show the last digits. Payouts start once we&apos;ve verified the account.
          </ThemedText>
          <PrimaryButton label="Save payout details" loading={busy} onPress={() => void submit()} />
          <PrimaryButton label="Cancel" variant="secondary" disabled={busy} onPress={() => {
            setDraft(emptyManualPayoutDraft(methods, shopCurrency));
            setOpen(false);
          }} />
        </>
      )}
    </View>
  );
}
