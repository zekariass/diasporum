/**
 * Manual bank transfer for an ad deposit: shows the transfer instructions (when the deposit
 * was just started) and takes the proof of transfer. A Diasporum admin verifies the proof;
 * only then does the deposit reach the campaign ledger.
 *
 * The instructions (account, amount, payment reference) are the ones the server returned when
 * the deposit started, handed over in memory by Add funds. No endpoint returns them again, and
 * the route carries only the payment id, so a link can never put its own details here; without a
 * hand-off (for example "Send proof" on the billing screen) the screen says so and takes the proof.
 */

import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useSession } from "@/core/session/session-provider";
import { PROOF_ALREADY_SUBMITTED_CODE, billingErrorCode } from "@/features/billing/utils/billing-errors";
import { humanizeKey } from "@/features/billing/utils/billing-format";
import { PROOF_NOTES_MAX, PROOF_REFERENCE_MAX } from "@/features/billing/utils/proof-validation";
import { FormInput } from "@/shared/components/form-input";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useHandedOffServerData } from "@/shared/payments/payment-page-handoff";
import { uploadMedia } from "@/shared/services/media-upload";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { AdsShell, InfoRow, Section } from "../components/ads-ui";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { DepositCheckoutView } from "../types/advertiser-types";
import { friendlyFundingMessage } from "../utils/ad-funding";
import { formatMinor } from "../utils/ad-money";

/** Receipt photos are images; the billing proof endpoint accepts OTHER (image/*) media. */
const RECEIPT_PURPOSE = "OTHER";
const BILLING = "/(app)/ads/billing";

function displayValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

type Errors = { reference?: string; notes?: string; form?: string };

export default function DepositTransferScreen() {
  const params = useLocalSearchParams<{ paymentId: string }>();
  const checkout = useHandedOffServerData<DepositCheckoutView>("adTransfer", params.paymentId);
  const api = useAdvertiserApi();
  const { apiClient } = useSession();
  const router = useRouter();

  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [receiptName, setReceiptName] = useState<string | null>(null);
  const [mediaObjectId, setMediaObjectId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  // The payment reference first, then the rest of the provider-defined details.
  const details = useMemo(
    () =>
      Object.entries(checkout?.details ?? {})
        .filter(([key, v]) => key !== "returnUrlPrefix" && displayValue(v) !== "")
        .sort(([a], [b]) => (a === "paymentReference" ? -1 : b === "paymentReference" ? 1 : 0)),
    [checkout],
  );

  const pickReceipt = async () => {
    setServerError(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setServerError(t("adFunds.photoPermission"));
      return;
    }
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
      setMediaObjectId(id);
      setReceiptName(asset.fileName ?? t("adFunds.receiptPhoto"));
      setErrors((e) => ({ ...e, form: undefined }));
    } catch (e) {
      setServerError(friendlyFundingMessage(e, t("adFunds.uploadFailed")));
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    setServerError(null);
    const found: Errors = {};
    if (!reference.trim() && !mediaObjectId) found.form = t("adFunds.proofRequired");
    if (reference.trim().length > PROOF_REFERENCE_MAX) found.reference = t("adFunds.referenceTooLong", { max: PROOF_REFERENCE_MAX });
    if (notes.trim().length > PROOF_NOTES_MAX) found.notes = t("adFunds.notesTooLong", { max: PROOF_NOTES_MAX });
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSubmitting(true);
    try {
      await api.submitDepositProof(params.paymentId, { proofReference: reference, mediaObjectId, notes });
      setSubmitted(true);
    } catch (e) {
      if (billingErrorCode(e) === PROOF_ALREADY_SUBMITTED_CODE) setSubmitted(true);
      else setServerError(friendlyFundingMessage(e, t("adFunds.submitFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <AdsShell title={t("adFunds.submittedTitle")} backFallback={BILLING}>
        <Section title={t("adFunds.submittedTitle")} icon="time-outline">
          <ThemedText style={TextStyles.body} themeColor="textSecondary">{t("adFunds.submittedBody")}</ThemedText>
        </Section>
        <PrimaryButton label={t("adFunds.backToBilling")} onPress={() => router.replace(BILLING as never)} />
      </AdsShell>
    );
  }

  return (
    <AdsShell title={t("adFunds.transferTitle")} backFallback={BILLING}>
      {checkout ? (
        <Section title={formatMinor(checkout.amountMinor, checkout.currencyCode)} icon="cash-outline">
          {checkout.instructions ? <ThemedText style={TextStyles.body}>{checkout.instructions}</ThemedText> : null}
          {details.map(([key, value]) => (
            <InfoRow key={key} label={humanizeKey(key)} value={displayValue(value)} />
          ))}
        </Section>
      ) : (
        <Section title={t("paymentPage.transferUnavailableTitle")} icon="information-circle-outline">
          <ThemedText style={TextStyles.body} themeColor="textSecondary">
            {t("paymentPage.transferUnavailableBody")}
          </ThemedText>
          <PrimaryButton
            label={t("adFunds.backToBilling")}
            variant="secondary"
            onPress={() => router.replace(BILLING as never)}
          />
        </Section>
      )}

      <Section title={t("adFunds.proofTitle")} icon="document-text-outline" error={errors.form ?? serverError}>
        <FormInput
          label={t("adFunds.proofReference")}
          value={reference}
          onChangeText={setReference}
          error={errors.reference}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder={t("adFunds.proofReferencePlaceholder")}
        />
        <View style={styles.receipt}>
          <PrimaryButton
            label={mediaObjectId ? t("adFunds.replaceReceipt") : t("adFunds.attachReceipt")}
            variant="secondary"
            onPress={pickReceipt}
            loading={uploading}
          />
          {receiptName ? (
            <ThemedText type="small" themeColor="textSecondary">{t("adFunds.attached", { name: receiptName })}</ThemedText>
          ) : null}
        </View>
        <FormInput label={t("adFunds.notes")} value={notes} onChangeText={setNotes} error={errors.notes} multiline />
      </Section>

      <PrimaryButton
        label={t("adFunds.submitProof")}
        onPress={submit}
        loading={submitting}
        disabled={uploading}
      />
    </AdsShell>
  );
}

const styles = StyleSheet.create({
  receipt: { gap: Spacing.two },
});
