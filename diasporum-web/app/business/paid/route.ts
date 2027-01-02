import type { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { attempt, getWorkspace, refreshDashboard, signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { BUSINESS_PREFIX, PERSONAL_ACCOUNT, accountPath, isUuid } from "@/lib/business/paths";

/**
 * Where a payment provider's page sends the payer back to (DIASPORUM_BILLING_WEB_RETURN_URL in the
 * backend). The address proves nothing: the backend asks the provider whether it was paid.
 */
export async function GET(request: NextRequest) {
  const paymentId = request.nextUrl.searchParams.get("paymentId");
  const cancelled = request.nextUrl.searchParams.get("result") === "cancelled";
  if (!isUuid(paymentId)) redirect(BUSINESS_PREFIX);
  await getWorkspace();

  const confirmed = cancelled ? null : await attempt(() => api.confirmPayment(paymentId));
  const campaign = await signedIn(async () => {
    const payment = (await api.adDeposits()).find((d) => d.paymentId === paymentId);
    return payment && (await api.campaigns()).find((c) => c.id === payment.campaignId);
  });
  if (!campaign) redirect(BUSINESS_PREFIX);
  refreshDashboard();
  const account = campaign.businessAccountId ?? PERSONAL_ACCOUNT;
  if (cancelled) redirect(accountPath(account, `ads/${campaign.id}/funds`, { cancelled: 1 }));
  const status = confirmed?.ok ? confirmed.data.status : "PENDING";
  redirect(accountPath(account, `ads/${campaign.id}`, { paid: status === "SUCCEEDED" ? "yes" : status === "PENDING" ? "waiting" : "no" }));
}
