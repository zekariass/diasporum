/** Paying for Premium by manual transfer. */
import React from "react";
import { useLocalSearchParams, useRouter } from "expo-router";

import { t } from "@/core/i18n";
import { BillingShell } from "../components/billing-shell";
import { ManualTransfer } from "../components/manual-transfer";

export default function PaymentInstructionsScreen() {
  const { paymentId } = useLocalSearchParams<{ paymentId: string }>();
  const router = useRouter();
  return (
    <BillingShell title={t("transfer.title")} backFallback="/(app)/billing">
      <ManualTransfer
        paymentId={paymentId}
        paidBody={t("transfer.paidPremium")}
        doneLabel={t("transfer.viewSubscription")}
        onDone={() => router.replace("/(app)/billing" as never)}
      />
    </BillingShell>
  );
}
