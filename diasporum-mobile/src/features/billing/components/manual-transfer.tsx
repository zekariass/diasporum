/**
 * The whole manual transfer, for Premium and for ad funds: which account to pay into, the
 * reference from the receipt, and what the automatic check made of it.
 */
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { FormInput } from "@/shared/components/form-input";
import { PrimaryButton } from "@/shared/components/primary-button";
import { uploadMedia } from "@/shared/services/media-upload";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useBillingApi } from "../hooks/use-billing-api";
import type { TransferAccount, TransferView } from "../types/billing-types";
import { PROOF_ALREADY_SUBMITTED_CODE, billingErrorCode, friendlyBillingMessage } from "../utils/billing-errors";
import { formatAmount } from "../utils/billing-format";
import { PROOF_REFERENCE_MAX, accountKey, payerDetailFor, payerDetailValid, transferStage, type TransferStage } from "../utils/transfer";

/** Receipt photos are images; the backend accepts OTHER (image/*) media as proof. */
const RECEIPT_PURPOSE = "OTHER";

const RESULT: Record<Exclude<TransferStage, "form" | "paid">, { icon: "time-outline" | "alert-circle-outline"; title: string; body: string; canChange: boolean }> = {
  checking: { icon: "time-outline", title: "transfer.checkingTitle", body: "transfer.checkingBody", canChange: false },
  notFound: { icon: "alert-circle-outline", title: "transfer.notFoundTitle", body: "transfer.notFoundBody", canChange: true },
  mismatch: { icon: "alert-circle-outline", title: "transfer.mismatchTitle", body: "transfer.mismatchBody", canChange: true },
  used: { icon: "alert-circle-outline", title: "transfer.usedTitle", body: "transfer.usedBody", canChange: true },
};

interface Props {
  paymentId: string;
  /** What the member got, shown once the transfer is confirmed. */
  paidBody: string;
  doneLabel: string;
  onDone: () => void;
}

type Errors = { reference?: string; payer?: string; form?: string };

export function ManualTransfer({ paymentId, paidBody, doneLabel, onDone }: Props) {
  const api = useBillingApi();
  const { apiClient } = useSession();
  const theme = useTheme();

  const [view, setView] = useState<TransferView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stage, setStage] = useState<TransferStage>("form");
  const [chosen, setChosen] = useState<string | null>(null);
  const [reference, setReference] = useState("");
  const [payer, setPayer] = useState("");
  const [receipt, setReceipt] = useState<{ id: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const v = await api.transfer(paymentId);
      setView(v);
      setStage(transferStage(v.status, v.proof));
      const used = v.accounts.find((a) => accountKey(a).toUpperCase() === v.proof?.bank) ?? v.accounts[0];
      setChosen((c) => c ?? (used ? accountKey(used) : null));
      setReference((r) => r || (v.proof?.reference ?? ""));
    } catch (e) {
      setLoadError(friendlyBillingMessage(e, t("transfer.loadFailed")));
    }
  }, [api, paymentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (loadError) return <ErrorState message={loadError} onRetry={() => void load()} />;
  if (!view) {
    return <ActivityIndicator style={styles.loading} color={theme.brand} accessibilityLabel={t("common.loading")} />;
  }

  const account = view.accounts.find((a) => accountKey(a) === chosen) ?? null;
  const detail = payerDetailFor(account?.bank);

  const attach = async () => {
    setErrors({});
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return setErrors({ form: t("transfer.photoPermission") });
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
    if (picked.canceled) return;
    const asset = picked.assets[0];
    setUploading(true);
    try {
      const id = await uploadMedia(
        apiClient,
        { uri: asset.uri, mimeType: (asset.mimeType ?? "image/jpeg").toLowerCase(), fileName: asset.fileName ?? undefined },
        RECEIPT_PURPOSE,
      );
      setReceipt({ id, name: asset.fileName ?? t("transfer.receiptPhoto") });
    } catch (e) {
      setErrors({ form: friendlyBillingMessage(e, t("transfer.uploadFailed")) });
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    const typed = reference.trim();
    const found: Errors = {};
    if (!typed && !receipt) found.reference = t("transfer.referenceRequired");
    if (typed.length > PROOF_REFERENCE_MAX) found.reference = t("transfer.referenceTooLong", { max: PROOF_REFERENCE_MAX });
    if (typed && !payerDetailValid(detail, payer)) {
      found.payer = detail?.kind === "account" ? t("transfer.payerDigitsShort", { count: detail.digits }) : t("transfer.payerPhoneRequired");
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSubmitting(true);
    try {
      const result = await api.submitProof(paymentId, {
        proofReference: typed,
        mediaObjectId: receipt?.id,
        bank: account ? accountKey(account) : null,
        payerDetail: detail ? payer : null,
      });
      setStage(result.status === "VERIFIED" ? "paid"
        : transferStage("PENDING", { status: "PENDING", check: result.check ?? null, bank: null, reference: null, rejectionReason: null }));
    } catch (e) {
      const code = billingErrorCode(e);
      if (code === PROOF_ALREADY_SUBMITTED_CODE) setStage("checking");
      // Settled meanwhile, by the automatic check or an admin.
      else if (code === "BILLING_PAYMENT_NOT_PENDING") await load();
      else setErrors({ form: friendlyBillingMessage(e, t("transfer.submitFailed")) });
    } finally {
      setSubmitting(false);
    }
  };

  if (stage === "paid") {
    return (
      <Result icon="checkmark-circle" color={theme.success} title={t("transfer.paidTitle")} body={paidBody}>
        <PrimaryButton label={doneLabel} onPress={onDone} />
      </Result>
    );
  }
  if (stage !== "form") {
    const result = RESULT[stage];
    return (
      <Result
        icon={result.icon}
        color={result.canChange ? theme.warning : theme.brand}
        title={t(result.title as Parameters<typeof t>[0])}
        body={t(result.body as Parameters<typeof t>[0], { amount: formatAmount(view.amount, view.currencyCode) })}
      >
        {result.canChange ? (
          <PrimaryButton label={t("transfer.changeReference")} onPress={() => setStage("form")} />
        ) : null}
        <PrimaryButton label={doneLabel} variant={result.canChange ? "ghost" : "primary"} onPress={onDone} />
      </Result>
    );
  }

  return (
    <View style={styles.root}>
      {view.proof?.status === "REJECTED" && view.proof.rejectionReason ? (
        <View style={[styles.notice, { backgroundColor: theme.warningSurface }]}>
          <ThemedText style={TextStyles.secondary}>{t("transfer.rejected", { reason: view.proof.rejectionReason })}</ThemedText>
        </View>
      ) : null}

      <View style={styles.step}>
        <ThemedText style={TextStyles.headline} accessibilityRole="header">
          {t("transfer.sendTitle", { amount: formatAmount(view.amount, view.currencyCode) })}
        </ThemedText>
        <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
          {view.accounts.length > 0 ? t("transfer.sendBody") : t("transfer.noAccounts")}
        </ThemedText>
        <View style={styles.accounts} accessibilityRole="radiogroup">
          {view.accounts.map((a) => (
            <AccountRow key={accountKey(a)} account={a} selected={a === account} onPress={() => {
              setChosen(accountKey(a));
              setErrors({});
            }} />
          ))}
        </View>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" selectable>
          {t("transfer.note", { reference: view.paymentReference })}
        </ThemedText>
      </View>

      <View style={styles.step}>
        <ThemedText style={TextStyles.headline} accessibilityRole="header">{t("transfer.confirmTitle")}</ThemedText>
        <FormInput
          label={t("transfer.reference")}
          value={reference}
          onChangeText={setReference}
          error={errors.reference}
          hint={t("transfer.referenceHint")}
          autoCapitalize="characters"
          autoCorrect={false}
        />
        {detail ? (
          <FormInput
            label={detail.kind === "phone" ? t("transfer.payerPhone") : t("transfer.payerDigits", { count: detail.digits })}
            value={payer}
            onChangeText={setPayer}
            error={errors.payer}
            hint={t("transfer.payerHint")}
            keyboardType={detail.kind === "phone" ? "phone-pad" : "number-pad"}
          />
        ) : null}
        <PrimaryButton
          label={receipt ? t("transfer.replaceReceipt") : t("transfer.attachReceipt")}
          variant="secondary"
          onPress={() => void attach()}
          loading={uploading}
        />
        {receipt ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">{t("transfer.attached", { name: receipt.name })}</ThemedText>
        ) : null}
      </View>

      {errors.form ? (
        <ThemedText accessibilityRole="alert" style={{ color: theme.error }}>{errors.form}</ThemedText>
      ) : null}
      <PrimaryButton
        label={submitting ? t("transfer.checkingNow") : t("transfer.submit")}
        onPress={() => void submit()}
        loading={submitting}
        disabled={uploading || view.accounts.length === 0}
      />
    </View>
  );
}

function AccountRow({ account, selected, onPress }: { account: TransferAccount; selected: boolean; onPress: () => void }) {
  const theme = useTheme();
  const name = account.bankName ?? "";
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={[name, account.accountNumber, account.accountName].filter(Boolean).join(", ")}
      style={[
        styles.account,
        { borderColor: selected ? theme.brand : theme.borderDefault, backgroundColor: selected ? theme.brandSubtle : theme.background },
      ]}
    >
      <View style={styles.accountText}>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">{name}</ThemedText>
        <ThemedText style={styles.number} selectable>{account.accountNumber}</ThemedText>
        {account.accountName ? <ThemedText style={TextStyles.secondary} selectable>{account.accountName}</ThemedText> : null}
      </View>
      <View style={[styles.radio, selected ? { borderColor: theme.brand, borderWidth: 6 } : { borderColor: theme.borderStrong }]} />
    </Pressable>
  );
}

function Result({ icon, color, title, body, children }: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  color: string;
  title: string;
  body: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.result}>
      <Ionicons name={icon} size={48} color={color} />
      <ThemedText style={[TextStyles.title, styles.center]} accessibilityRole="header">{title}</ThemedText>
      <ThemedText style={[TextStyles.body, styles.center]} themeColor="textSecondary" accessibilityLiveRegion="polite">{body}</ThemedText>
      <View style={styles.resultActions}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: Spacing.five },
  root: { gap: Spacing.four },
  notice: { borderRadius: BorderRadius.md, padding: Spacing.three - 4 },
  step: { gap: Spacing.two + 4 },
  accounts: { gap: Spacing.two },
  account: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    padding: Spacing.three - 2,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
  },
  accountText: { flex: 1, gap: 2 },
  number: { ...TextStyles.headline, fontVariant: ["tabular-nums"] },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2 },
  result: { alignItems: "center", gap: Spacing.three, paddingVertical: Spacing.five },
  resultActions: { alignSelf: "stretch", gap: Spacing.two, marginTop: Spacing.two },
  center: { textAlign: "center" },
});
