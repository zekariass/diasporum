/** Mirrors `ModerationQueueService.ReportView` (`/api/v1/moderation/**`). */
export interface ReportView {
  id: string;
  reporterId: string;
  communityId: string | null;
  countryId: string | null;
  targetType: string;
  targetId: string;
  reason: string;
  details: string | null;
  status: ReportStatus;
  createdAt: string;
  /** Null when no module can describe the target (only dismiss is possible). */
  authorId: string | null;
  excerpt: string | null;
  contentStatus: string | null;
}

export type ReportStatus = "OPEN" | "TRIAGED" | "IN_REVIEW" | "ACTIONED" | "DISMISSED";

export const REPORT_FILTERS: ReportStatus[] = ["OPEN", "ACTIONED", "DISMISSED"];

export type ModerationAction = "DISMISS" | "REMOVE_CONTENT" | "MUTE" | "BAN";

export const REASON_MAX = 2000;
export const MUTE_DAYS_MAX = 365;
