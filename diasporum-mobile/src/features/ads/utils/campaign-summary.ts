/**
 * Words and figures for a campaign row on the Ads Manager home. Everything is
 * derived from server fields; nothing here estimates delivery.
 */
import type { CampaignView } from "../types/advertiser-types";
import { formatMinor } from "./ad-money";
import { FORMAT_LABELS } from "./creative-form";

export type HomeFilter = "ALL" | "ACTIVE" | "IN_REVIEW" | "ENDED";

export const HOME_FILTERS: { value: HomeFilter; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "ACTIVE", label: "Active" },
  { value: "IN_REVIEW", label: "In review" },
  { value: "ENDED", label: "Ended" },
];

export function matchesHomeFilter(campaign: Pick<CampaignView, "status">, filter: HomeFilter): boolean {
  switch (filter) {
    case "ACTIVE":
      return campaign.status === "ACTIVE";
    case "IN_REVIEW":
      return campaign.status === "PENDING_REVIEW";
    case "ENDED":
      return campaign.status === "COMPLETED" || campaign.status === "CANCELLED";
    default:
      return true;
  }
}

export function campaignBudgetMinor(c: CampaignView): number | null {
  return c.pricingModel === "FIXED_FEE" ? c.fixedFeeAmountMinor : c.budgetLimitMinor;
}

export function spentFraction(c: CampaignView): number {
  const budget = campaignBudgetMinor(c);
  return budget && budget > 0 ? Math.min(1, Math.max(0, c.totalSpendMinor / budget)) : 0;
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

const DAY_MS = 86_400_000;

function runningTail(c: CampaignView, now: Date): string {
  const start = new Date(c.startsAt).getTime();
  const end = new Date(c.endsAt).getTime();
  if (start > now.getTime()) return `starts ${shortDate(c.startsAt)}`;
  if (end <= now.getTime()) return `ended ${shortDate(c.endsAt)}`;
  const days = Math.ceil((end - now.getTime()) / DAY_MS);
  return days === 1 ? "last day" : `${days} days left`;
}

/** "£84.00 of £150.00 spent · 6 days left", or why nothing is being spent. */
export function budgetLine(c: CampaignView, now = new Date()): string {
  if (c.status === "REJECTED") {
    return c.rejectionReason ? `Rejected: ${c.rejectionReason}` : "Rejected: open to see why";
  }
  const budget = campaignBudgetMinor(c);
  const spent = formatMinor(c.totalSpendMinor, c.currencyCode);
  const money = budget === null ? `${spent} spent` : `${spent} of ${formatMinor(budget, c.currencyCode)} spent`;
  const tail: Record<string, string> = {
    DRAFT: "not submitted yet",
    PENDING_REVIEW: "starts after approval",
    PENDING_PAYMENT: "starts after payment",
    PAUSED: "paused",
    BUDGET_EXHAUSTED: "budget used up",
    COMPLETED: `ended ${shortDate(c.endsAt)}`,
    CANCELLED: "cancelled",
  };
  return `${money} · ${tail[c.status] ?? runningTail(c, now)}`;
}

/** Ids whose names the audience summary needs: communities, else countries. */
export function audienceIds(c: CampaignView): string[] {
  const included = c.targets.filter((t) => t.mode === "INCLUDE");
  const communities = included.flatMap((t) => (t.communityId ? [t.communityId] : []));
  return communities.length ? communities : included.flatMap((t) => (t.countryId ? [t.countryId] : []));
}

/** "CPM · Ethiopians in the UK +2 · Feed card". */
export function campaignMeta(c: CampaignView, names: Readonly<Record<string, string>>): string {
  const charge = c.chargeModel === "FLAT" ? "Fixed daily" : c.chargeModel;
  const ids = audienceIds(c);
  const first = ids.length ? names[ids[0]] : undefined;
  const audience = first ? (ids.length > 1 ? `${first} +${ids.length - 1}` : first) : null;
  const creative = c.creatives.find((item) => item.status !== "ARCHIVED");
  const format = creative ? (FORMAT_LABELS[creative.format] ?? null) : "No creative";
  return [charge, audience, format].filter(Boolean).join(" · ");
}

/** "+12% vs previous 7 days"; null when there is nothing earlier to compare with. */
export function changeLabel(current: number, previous: number, period = "previous 7 days"): string | null {
  if (previous <= 0) return null;
  const percent = Math.round(((current - previous) / previous) * 100);
  return percent === 0 ? `Level with ${period}` : `${percent > 0 ? "+" : ""}${percent}% vs ${period}`;
}
