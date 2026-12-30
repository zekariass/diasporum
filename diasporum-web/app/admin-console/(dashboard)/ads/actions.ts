"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { approveCampaign, rejectCampaign, setNetworkFill } from "@/lib/ads/api";
import { guarded, type FinanceState } from "@/lib/shop-finance/action";
import { REJECTION_REASON_MAX, REJECTION_REASON_MIN } from "@/lib/ads/types";
import { isApiError, type ApiError } from "@/lib/api/types";
import { consoleLoginPath } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";

export interface ReviewState {
  error?: string;
  reasonError?: string;
  reason?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Approve or reject a campaign under review. Authorization is the backend's: the bearer
 * comes from the caller's own session cookie and `/admin/ads/**` requires PLATFORM_ADMIN,
 * so a non-admin (or a forged action call) gets 403 and nothing changes.
 */
export async function reviewCampaign(_prev: ReviewState, formData: FormData): Promise<ReviewState> {
  const campaignId = String(formData.get("campaignId") ?? "");
  const decision = formData.get("decision");
  if (!UUID.test(campaignId) || (decision !== "approve" && decision !== "reject")) {
    return { error: "Invalid review request." };
  }

  const reason = String(formData.get("reason") ?? "").trim();
  if (decision === "reject" && (reason.length < REJECTION_REASON_MIN || reason.length > REJECTION_REASON_MAX)) {
    return {
      reason,
      reasonError: `Give the advertiser a reason of ${REJECTION_REASON_MIN}–${REJECTION_REASON_MAX} characters.`,
    };
  }

  let failure: ApiError | null = null;
  try {
    if (decision === "approve") await approveCampaign(campaignId);
    else await rejectCampaign(campaignId, reason);
  } catch (e) {
    if (!isApiError(e)) throw e;
    failure = e;
  }

  if (failure) {
    if (failure.status === 401) redirect(consoleLoginPath("expired"));
    return { reason, ...reviewError(failure) };
  }

  const outcome = decision === "approve" ? "approved" : "rejected";
  redirect(consolePath(`/ads?reviewed=${outcome}&campaign=${campaignId}`));
}

function reviewError(e: ApiError): Pick<ReviewState, "error" | "reasonError"> {
  switch (e.code) {
    case "AD_CAMPAIGN_NOT_PENDING_REVIEW":
      return { error: "This campaign is no longer pending review — someone may have reviewed it already. Reload to see its status." };
    case "AD_REASON_REQUIRED":
      return { reasonError: `Give the advertiser a reason of ${REJECTION_REASON_MIN}–${REJECTION_REASON_MAX} characters.` };
    case "AD_CAMPAIGN_NOT_FOUND":
      return { error: "This campaign no longer exists." };
    case "PLATFORM_ADMIN_REQUIRED":
      return { error: "Your account no longer has platform-admin access." };
  }
  return { error: `${e.message} (${e.code})` };
}

/** Turns Google ads in empty feed slots on or off. PLATFORM_ADMIN is enforced by the backend. */
export async function setNetworkFillAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const enabled = formData.get("enabled");
  if (enabled !== "true" && enabled !== "false") return { error: "Invalid request." };
  const result = await guarded(() => setNetworkFill(enabled === "true"));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: enabled === "true" ? "Google ads are on." : "Google ads are off." };
}
