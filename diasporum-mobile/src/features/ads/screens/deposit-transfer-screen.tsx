/** Paying for ads or a boost by manual transfer. */
import React from "react";
import { useLocalSearchParams, useRouter } from "expo-router";

import { t } from "@/core/i18n";
import { ManualTransfer } from "@/features/billing/components/manual-transfer";
import { AdsShell } from "../components/ads-ui";

const BILLING = "/(app)/ads/billing";

export default function DepositTransferScreen() {
  const { paymentId } = useLocalSearchParams<{ paymentId: string }>();
  const router = useRouter();
  return (
    <AdsShell title={t("transfer.title")} backFallback={BILLING}>
      <ManualTransfer
        paymentId={paymentId}
        paidBody={t("adFunds.paidBody")}
        doneLabel={t("adFunds.backToBilling")}
        onDone={() => router.replace(BILLING as never)}
      />
    </AdsShell>
  );
}
