"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { isApiError, type ApiError } from "@/lib/api/types";
import { consoleLoginPath } from "@/lib/console/access";
import { actOnReport } from "@/lib/moderation/api";
import { MUTE_DAYS_MAX, REASON_MAX, type ModerationAction } from "@/lib/moderation/types";

export interface ActionState {
  error?: string;
  done?: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS: ModerationAction[] = ["DISMISS", "REMOVE_CONTENT", "MUTE", "BAN"];

/** Authorization is the backend's: it checks the caller's own session on every action. */
export async function resolveReport(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const reportId = String(formData.get("reportId") ?? "");
  const action = String(formData.get("action") ?? "") as ModerationAction;
  const reason = String(formData.get("reason") ?? "").trim();
  const rawDays = String(formData.get("days") ?? "").trim();
  const days = rawDays === "" ? null : Number(rawDays);

  if (!UUID.test(reportId) || !ACTIONS.includes(action)) return { error: "Invalid moderation request." };
  if (!reason || reason.length > REASON_MAX) return { error: `Give a reason of up to ${REASON_MAX} characters.` };
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > MUTE_DAYS_MAX)) {
    return { error: `Days must be a whole number from 1 to ${MUTE_DAYS_MAX}.` };
  }
  if (action === "MUTE" && days === null) return { error: "A mute needs a number of days." };

  let failure: ApiError | null = null;
  try {
    await actOnReport(reportId, { action, reason, days: action === "MUTE" || action === "BAN" ? days : null });
  } catch (e) {
    if (!isApiError(e)) throw e;
    failure = e;
  }
  if (failure) {
    if (failure.status === 401) redirect(consoleLoginPath("expired"));
    return { error: reportError(failure) };
  }
  refresh();
  return { done: true };
}

function reportError(e: ApiError): string {
  switch (e.code) {
    case "REPORT_ALREADY_RESOLVED":
      return "Someone already resolved this report. Reload the queue.";
    case "CANNOT_MODERATE_OWN_CONTENT":
      return "You can't moderate your own content.";
    case "CANNOT_RESTRICT_ADMIN":
      return "Platform admins can't be muted or banned.";
    case "TARGET_NOT_REMOVABLE":
      return "This kind of content can't be removed from here.";
    case "TARGET_HAS_NO_AUTHOR":
      return "There is no author to restrict for this report.";
  }
  return `${e.message} (${e.code})`;
}
