/**
 * Campaign/creative status presentation and which advertiser actions are
 * valid in each status. Mirrors the transitions AdCampaignService accepts and
 * the database trigger enforces; the backend still has the final say.
 */

import type {
  CampaignStatus,
  CampaignView,
  CreativeStatus,
} from "../types/advertiser-types";

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  PENDING_REVIEW: { label: "In review", tone: "warning" },
  REJECTED: { label: "Rejected", tone: "danger" },
  PENDING_PAYMENT: { label: "Awaiting payment", tone: "warning" },
  ACTIVE: { label: "Active", tone: "success" },
  PAUSED: { label: "Paused", tone: "neutral" },
  BUDGET_EXHAUSTED: { label: "Budget used up", tone: "warning" },
  COMPLETED: { label: "Completed", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export const CREATIVE_STATUS: Record<CreativeStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  PENDING_REVIEW: { label: "In review", tone: "warning" },
  APPROVED: { label: "Approved", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  ARCHIVED: { label: "Archived", tone: "neutral" },
};

export function campaignStatusInfo(status: string) {
  return CAMPAIGN_STATUS[status as CampaignStatus] ?? { label: status, tone: "neutral" as const };
}

export function creativeStatusInfo(status: string) {
  return CREATIVE_STATUS[status as CreativeStatus] ?? { label: status, tone: "neutral" as const };
}

/** One-line explanation of what happens next, shown on the campaign screen. */
export const CAMPAIGN_STATUS_HINT: Partial<Record<CampaignStatus, string>> = {
  DRAFT: "Add at least one creative, then submit for review.",
  PENDING_REVIEW: "Our team is reviewing your campaign. You can withdraw it to make changes.",
  REJECTED: "Edit the campaign or its creatives, then submit again.",
  PENDING_PAYMENT:
    "Approved. Your campaign starts once your payment is confirmed by the Diasporum team.",
  ACTIVE: "Your ads are eligible to show in the selected placements.",
  PAUSED: "Your ads are not showing. Resume to continue.",
  BUDGET_EXHAUSTED:
    "Your budget has been used up. Contact the Diasporum team to add funds and keep running.",
  COMPLETED: "This campaign has ended.",
  CANCELLED: "This campaign was cancelled. Contact support about any unspent funds.",
};

export interface CampaignActions {
  edit: boolean;
  submit: boolean;
  withdraw: boolean;
  pause: boolean;
  resume: boolean;
  cancel: boolean;
  delete: boolean;
  addCreative: boolean;
}

const DRAFT_LIKE: CampaignStatus[] = ["DRAFT", "REJECTED"];
const TERMINAL: CampaignStatus[] = ["COMPLETED", "CANCELLED"];

export function campaignActions(
  c: Pick<CampaignView, "status" | "fundedMinor" | "creatives">,
): CampaignActions {
  const s = c.status;
  const liveCreatives = c.creatives.filter((cr) => cr.status !== "ARCHIVED");
  return {
    edit: DRAFT_LIKE.includes(s),
    submit: DRAFT_LIKE.includes(s) && liveCreatives.length > 0,
    withdraw: s === "PENDING_REVIEW",
    pause: s === "ACTIVE" || s === "BUDGET_EXHAUSTED",
    resume: s === "PAUSED",
    cancel: !TERMINAL.includes(s),
    // The backend also refuses once any money has been recorded.
    delete: s === "DRAFT" && c.fundedMinor === 0,
    addCreative: !TERMINAL.includes(s),
  };
}

export type CampaignFilter = "ALL" | "LIVE" | "DRAFTS" | "ENDED";

const FILTER_STATUSES: Record<Exclude<CampaignFilter, "ALL">, CampaignStatus[]> = {
  LIVE: ["ACTIVE", "PAUSED", "BUDGET_EXHAUSTED", "PENDING_PAYMENT"],
  DRAFTS: ["DRAFT", "PENDING_REVIEW", "REJECTED"],
  ENDED: ["COMPLETED", "CANCELLED"],
};

export function filterCampaigns<T extends { status: CampaignStatus }>(
  items: T[],
  filter: CampaignFilter,
): T[] {
  if (filter === "ALL") return items;
  return items.filter((c) => FILTER_STATUSES[filter].includes(c.status));
}

/** Creatives can be edited until archived or the campaign ends. */
export function canEditCreative(campaignStatus: string, creativeStatus: string): boolean {
  return (
    !TERMINAL.includes(campaignStatus as CampaignStatus) && creativeStatus !== "ARCHIVED"
  );
}
