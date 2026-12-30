/**
 * PayoutAccountsScreen — where an organiser's ticket money is sent
 * (route: /(app)/events/payout-accounts?businessAccountId=&currency=).
 *
 * Lists the viewer's (or a business's) payout accounts with masked details,
 * verification status and the default marker; adds a new account through a
 * form driven by the country's field requirements (bank / mobile money, or
 * free-text "Other"); deletes unused accounts. Accounts aren't edited in
 * place — an edit resets verification server-side and the stored values are
 * only ever masked, so changing details means adding a new account.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { safeBack } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import type { CountryView } from "@/features/communities/types/community-types";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import { useTheme } from "@/hooks/use-theme";
import { ChoiceChip, Field } from "@/shared/components/form-controls";
import { FormInput } from "@/shared/components/form-input";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { RowSkeleton, StateView } from "@/shared/components/screen-states";
import { SelectField } from "@/shared/components/select-field";
import { Sheet } from "@/shared/components/sheet";

import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { StatusChip } from "../components/ticket-ui";
import { ToggleRow } from "../components/ticket-type-editor";
import { createPayoutAccountsApi, type PayoutAccountsApi } from "../services/payout-accounts-api";
import type { PayoutAccount, PayoutFieldRequirement, PayoutMethod } from "../types/ticket-types";
import {
  accountCommand,
  accountErrorMessage,
  accountSummary,
  availableMethods,
  emptyAccountDraft,
  DELETE_ACCOUNT_NOTE,
  fieldLabel,
  isNumericField,
  isSensitiveField,
  METHOD_LABELS,
  verificationDetail,
  verificationLabel,
  verificationTone,
  type PayoutAccountDraft,
} from "../utils/payout-accounts";
import { appAlert } from "@/shared/components/alert-host";

export default function PayoutAccountsScreen() {
  
  const theme = useTheme();
  const params = useLocalSearchParams<{ businessAccountId?: string; currency?: string }>();
  const businessAccountId = params.businessAccountId || null;
  const { apiClient, session } = useSession();
  const api = useMemo(() => createPayoutAccountsApi(apiClient), [apiClient]);

  const [accounts, setAccounts] = useState<PayoutAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.list(businessAccountId);
      setAccounts(res.items);
      setError(null);
    } catch (err) {
      setError(accountErrorMessage(err, "Check your connection and try again."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, businessAccountId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const remove = (a: PayoutAccount) =>
    appAlert("Delete payout account?", `${accountSummary(a)}\n\n${DELETE_ACCOUNT_NOTE}`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await api.remove(a.id);
            setAccounts((prev) => prev.filter((x) => x.id !== a.id));
          } catch (err) {
            appAlert("Couldn't delete", accountErrorMessage(err));
          }
        },
      },
    ]);

  let body: React.ReactNode;
  if (loading) {
    body = <RowSkeleton rows={3} avatarSize={40} label="Loading payout accounts" />;
  } else if (error) {
    body = (
      <StateView
        icon="cloud-offline-outline"
        tone="error"
        title="Couldn't load payout accounts"
        body={error}
        actionLabel="Try again"
        actionIcon="refresh"
        onAction={() => {
          setLoading(true);
          void load();
        }}
      />
    );
  } else {
    body = (
      <FlatList
        data={accounts}
        keyExtractor={(a) => a.id}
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
        contentContainerStyle={accounts.length ? styles.list : styles.emptyList}
        ListHeaderComponent={
          accounts.length ? (
            <ThemedText style={styles.intro} themeColor="textSecondary">
              Diasporum pays ticket money into the default account once it&apos;s verified. To change
              details, add a new account and delete the old one.
            </ThemedText>
          ) : undefined
        }
        ListEmptyComponent={
          <StateView
            icon="wallet-outline"
            tone="primary"
            title="Add a payout account"
            body="Tell us where to send your ticket money. We check new accounts before the first payout."
            actionLabel="Add payout account"
            actionIcon="add"
            onAction={() => setAdding(true)}
          />
        }
        ListFooterComponent={
          accounts.length ? (
            <PrimaryButton label="Add payout account" variant="secondary" onPress={() => setAdding(true)} />
          ) : undefined
        }
        renderItem={({ item: a }) => (
          <View style={[styles.card, { borderColor: theme.border }]}>
            <View style={[styles.icon, { backgroundColor: theme.brandSubtle }]}>
              <Ionicons
                name={a.payoutMethod === "MOBILE_MONEY" ? "phone-portrait-outline" : a.payoutMethod === "OTHER" ? "document-text-outline" : "business-outline"}
                size={20}
                color={theme.brand}
              />
            </View>
            <View style={styles.cardMain}>
              <View style={styles.titleRow}>
                <ThemedText style={styles.title}>
                  {accountSummary(a)}
                </ThemedText>
                {a.isDefault ? <StatusChip label="Default" tone="info" /> : null}
              </View>
              <ThemedText style={styles.sub} themeColor="textSecondary">
                {[a.accountHolderName, METHOD_LABELS[a.payoutMethod as PayoutMethod] ?? a.payoutMethod, a.currencyCode]
                  .filter(Boolean)
                  .join(" · ")}
              </ThemedText>
              <View style={styles.statusRow}>
                <StatusChip label={verificationLabel(a.verificationStatus)} tone={verificationTone(a.verificationStatus)} />
              </View>
              <ThemedText
                style={[styles.sub, a.verificationStatus === "REJECTED" ? { color: theme.error } : null]}
                themeColor={a.verificationStatus === "REJECTED" ? undefined : "textSecondary"}
              >
                {verificationDetail(a.verificationStatus, a.verificationNotes)}
              </ThemedText>
            </View>
            <Pressable
              onPress={() => remove(a)}
              hitSlop={8}
              style={styles.deleteBtn}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${accountSummary(a)}`}
            >
              <Ionicons name="trash-outline" size={18} color={theme.textSecondary} />
            </Pressable>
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
          <ThemedText style={styles.headerTitle}>Payout accounts</ThemedText>
        </View>
        {body}
      </SafeAreaView>
      {adding ? (
        <AddAccountSheet
          api={api}
          businessAccountId={businessAccountId}
          defaultCountryId={session?.profile?.currentCountryId ?? ""}
          defaultCurrency={params.currency ?? ""}
          firstAccount={accounts.length === 0}
          onClose={() => setAdding(false)}
          onCreated={(a) => {
            setAccounts((prev) => [
              ...prev.map((x) => (a.isDefault ? { ...x, isDefault: false } : x)),
              a,
            ]);
            setAdding(false);
          }}
        />
      ) : null}
    </ThemedView>
  );
}

function AddAccountSheet({
  api,
  businessAccountId,
  defaultCountryId,
  defaultCurrency,
  firstAccount,
  onClose,
  onCreated,
}: {
  api: PayoutAccountsApi;
  businessAccountId: string | null;
  defaultCountryId: string;
  defaultCurrency: string;
  firstAccount: boolean;
  onClose: () => void;
  onCreated: (a: PayoutAccount) => void;
}) {
  const theme = useTheme();
  const { apiClient } = useSession();
  const taxonomy = useMemo(() => createTaxonomyApi(apiClient), [apiClient]);
  const [draft, setDraft] = useState<PayoutAccountDraft>(() =>
    emptyAccountDraft(defaultCountryId, defaultCurrency, firstAccount),
  );
  const [countries, setCountries] = useState<CountryView[]>([]);
  const [requirements, setRequirements] = useState<PayoutFieldRequirement[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<PayoutAccountDraft>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => {
    taxonomy
      .countries({ active: true })
      .then((res) => setCountries(res.items))
      .catch(() => setCountries([]));
  }, [taxonomy]);

  useEffect(() => {
    if (!draft.countryId) return;
    let cancelled = false;
    api
      .requirements(draft.countryId)
      .then((res) => {
        if (cancelled) return;
        setRequirements(res.items);
        // Keep the chosen method when the new country offers it.
        setDraft((d) => {
          const methods = availableMethods(res.items);
          return methods.includes(d.method) ? d : { ...d, method: methods[0], fields: {} };
        });
      })
      .catch(() => {
        if (!cancelled) setRequirements([]);
      });
    return () => {
      cancelled = true;
    };
  }, [api, draft.countryId]);

  const methods = requirements ? availableMethods(requirements) : [];
  const req = requirements?.find((r) => r.payoutMethod === draft.method) ?? null;
  const fieldKeys = req ? [...req.requiredFields, ...req.optionalFields] : [];

  const save = async () => {
    const built = accountCommand(draft, req, businessAccountId);
    if (!built.ok) {
      setError(built.error);
      setErrorField(built.field ?? null);
      return;
    }
    setSaving(true);
    setError(null);
    setErrorField(null);
    try {
      onCreated(await api.create(built.body));
    } catch (err) {
      setErrorField(null);
      setError(accountErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible
      title="Add payout account"
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          {error && (!errorField || errorField === "country") ? (
            <ThemedText style={[styles.error, { color: theme.danger }]} accessibilityRole="alert">
              {error}
            </ThemedText>
          ) : null}
          {error && errorField && errorField !== "country" ? (
            <ThemedText style={[styles.error, { color: theme.danger }]} accessibilityRole="alert">
              Some details need fixing. Check the field marked in red.
            </ThemedText>
          ) : null}
          <PrimaryButton label="Save payout account" onPress={() => void save()} loading={saving} />
        </View>
      }
    >
      <SelectField
        label="Country of the account"
        value={draft.countryId || undefined}
        options={countries.map((c) => ({ id: c.id, label: c.name, emoji: c.flagEmoji ?? undefined }))}
        onChange={(countryId) => set({ countryId, fields: {} })}
        placeholder="Choose a country"
        modalTitle="Country"
        searchPlaceholder="Search countries"
      />
      {draft.countryId && requirements ? (
        <Field label="How should we pay you?">
          {needsOptionSheet(methods.length) ? (
            <OptionSheetField
              title="How should we pay you?"
              options={methods.map((m) => ({ id: m, label: METHOD_LABELS[m] }))}
              value={draft.method}
              onChange={(method) => {
                if (method != null)
                  set({ method: method as PayoutMethod, fields: {} });
              }}
              clearable={false}
            />
          ) : (
            <View style={styles.chips}>
              {methods.map((m) => (
                <ChoiceChip
                  key={m}
                  label={METHOD_LABELS[m]}
                  selected={draft.method === m}
                  onPress={() => set({ method: m, fields: {} })}
                />
              ))}
            </View>
          )}
        </Field>
      ) : null}
      <FormInput
        label="Account holder name"
        value={draft.holder}
        onChangeText={(holder) => set({ holder })}
        placeholder="As shown on the account"
        autoCapitalize="words"
        maxLength={200}
        error={errorField === "holder" ? error : null}
      />
      <FormInput
        label="Currency"
        value={draft.currency}
        onChangeText={(currency) => set({ currency: currency.toUpperCase() })}
        placeholder="GBP"
        autoCapitalize="characters"
        maxLength={3}
        hint="The three-letter code of the account's currency."
        error={errorField === "currency" ? error : null}
      />
      {draft.method === "OTHER" ? (
        <FormInput
          label="Payment details"
          value={draft.otherDetails}
          onChangeText={(otherDetails) => set({ otherDetails })}
          placeholder="e.g. PayPal email, or bank details we don't list yet"
          multiline
          maxLength={1000}
          error={errorField === "other" ? error : null}
        />
      ) : (
        fieldKeys.map((key) => {
          const required = req?.requiredFields.includes(key) ?? false;
          const label = fieldLabel(req, key);
          const sensitive = isSensitiveField(key);
          const hidden = sensitive && !revealed[key];
          return (
            <FormInput
              key={key}
              label={required ? label : `${label} (optional)`}
              value={draft.fields[key] ?? ""}
              onChangeText={(v) => set({ fields: { ...draft.fields, [key]: v } })}
              keyboardType={
                isNumericField(req, key) ? "number-pad" : key.includes("phone") ? "phone-pad" : "default"
              }
              autoCapitalize={key.includes("name") ? "words" : "characters"}
              // Account numbers are typed masked and kept out of autofill and the keyboard's suggestions.
              secureTextEntry={hidden}
              autoCorrect={false}
              spellCheck={false}
              autoComplete="off"
              importantForAutofill="no"
              error={errorField === key ? error : null}
              endAdornment={
                sensitive ? (
                  <Pressable
                    onPress={() => setRevealed((r) => ({ ...r, [key]: !r[key] }))}
                    hitSlop={6}
                    style={styles.reveal}
                    accessibilityRole="button"
                    accessibilityLabel={hidden ? `Show ${label}` : `Hide ${label}`}
                  >
                    <ThemedText style={[styles.revealText, { color: theme.brand }]}>
                      {hidden ? "Show" : "Hide"}
                    </ThemedText>
                  </Pressable>
                ) : null
              }
            />
          );
        })
      )}
      <ToggleRow
        label="Use as default"
        hint="Payouts go to the default account."
        value={draft.makeDefault}
        onChange={(makeDefault) => set({ makeDefault })}
      />
      <ThemedText style={styles.note} themeColor="textSecondary">
        Your details are encrypted and only shown masked, even to you. Diasporum verifies new accounts before sending money.
      </ThemedText>
    </Sheet>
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
  headerTitle: { flex: 1, fontSize: 17, lineHeight: 23, fontWeight: "700" },
  revealText: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  reveal: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" },
  list: { padding: Spacing.three, gap: Spacing.three },
  emptyList: { flexGrow: 1 },
  intro: { fontSize: 13, lineHeight: 19, marginBottom: Spacing.one },
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.three,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
  },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  cardMain: { flex: 1, minWidth: 0, gap: 3 },
  titleRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: Spacing.two },
  title: { fontSize: 15, lineHeight: 21, fontWeight: "700", flexShrink: 1 },
  sub: { fontSize: 13, lineHeight: 18 },
  statusRow: { flexDirection: "row", flexWrap: "wrap", marginTop: 2 },
  deleteBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginTop: -Spacing.two },
  footer: { gap: Spacing.two },
  error: { fontSize: 13, lineHeight: 18 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  note: { fontSize: 13, lineHeight: 19 },
});
