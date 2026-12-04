import "server-only";
import { apiFetch } from "@/lib/api/server";
import type { ModerationAction, ReportStatus, ReportView } from "./types";

/** `ModerationController` — platform admins see every report. */

export async function getReports(status: ReportStatus): Promise<ReportView[]> {
  return (await apiFetch<{ items: ReportView[] }>("/moderation/reports", { query: { status } })).items;
}

export function actOnReport(
  reportId: string,
  input: { action: ModerationAction; reason: string; days: number | null },
): Promise<void> {
  return apiFetch<void>(`/moderation/reports/${encodeURIComponent(reportId)}/actions`, {
    method: "POST",
    body: input,
  });
}
