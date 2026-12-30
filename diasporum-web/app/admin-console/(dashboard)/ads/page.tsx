import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { NetworkFillControl } from "@/components/console/network-fill-control";
import { ApiProblem, Badge, EmptyState, Notice, PageHeader, Panel, SkeletonRows } from "@/components/console/ui";
import { getNetworkFill, getReviewQueue } from "@/lib/ads/api";
import { advertiserLabel, formatDateTime, humanize, pricingSummary } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";

export const metadata: Metadata = { title: "Ad review" };

export default function AdReviewQueuePage({ searchParams }: PageProps<"/admin-console/ads">) {
  return (
    <>
      <PageHeader
        title="Ad review"
        description="Campaigns submitted for review. Approving activates the campaign when funded, otherwise it waits for payment. Rejections are shown to the advertiser."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <ReviewOutcome searchParams={searchParams} />
            <NetworkFill />
            <Queue />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

/** Confirmation after a review action redirects back here (`?reviewed=approved|rejected&campaign=`). */
async function ReviewOutcome({ searchParams }: Pick<PageProps<"/admin-console/ads">, "searchParams">) {
  const sp = await searchParams;
  const reviewed = typeof sp.reviewed === "string" ? sp.reviewed : null;
  const campaign = typeof sp.campaign === "string" && /^[0-9a-f-]{36}$/i.test(sp.campaign) ? sp.campaign : null;
  if (reviewed !== "approved" && reviewed !== "rejected") return null;
  return (
    <Notice tone={reviewed === "approved" ? "success" : "info"}>
      Campaign {reviewed}.{" "}
      {campaign && (
        <Link href={consolePath(`/ads/${campaign}`)} className="font-semibold underline underline-offset-2">
          View campaign
        </Link>
      )}
    </Notice>
  );
}

/** The global switch for Google ads in feed slots members' campaigns leave empty. */
async function NetworkFill() {
  const result = await adminLoad(getNetworkFill);
  if (!result.ok) return <ApiProblem error={result.error} />;
  const { enabled, updatedAt } = result.data;
  return (
    <Panel
      title="Google ads in the feed"
      aside={<Badge tone={enabled ? "success" : "neutral"}>{enabled ? "On" : "Off"}</Badge>}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-xl space-y-1 text-sm text-ink-soft">
          <p>
            When on, feed ad slots that members&apos; campaigns leave empty show a Google ad. Members&apos; ads always come
            first; subscribers and other surfaces never get Google ads.
          </p>
          {updatedAt && <p className="text-xs text-muted">Last changed {formatDateTime(updatedAt)}</p>}
        </div>
        <NetworkFillControl enabled={enabled} />
      </div>
    </Panel>
  );
}

async function Queue() {
  const result = await adminLoad(getReviewQueue);
  if (!result.ok) return <ApiProblem error={result.error} />;
  const campaigns = result.data;
  const base = consolePath("/ads");

  if (campaigns.length === 0) {
    return <EmptyState title="The review queue is clear" body="New submissions appear here as soon as advertisers send them for review." />;
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-white">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <p className="text-sm font-semibold text-ink">
          {campaigns.length} pending {campaigns.length === 1 ? "campaign" : "campaigns"}
        </p>
        <p className="text-xs text-muted">Oldest submissions first</p>
      </div>
      <ul className="divide-y divide-line">
        {campaigns.map((c) => {
          const advertiser = advertiserLabel(c);
          const pendingCreatives = c.creatives.filter((cr) => cr.status === "PENDING_REVIEW").length;
          return (
            <li key={c.id}>
              <Link
                href={`${base}/${c.id}`}
                className="grid gap-3 px-5 py-4 transition hover:bg-brand-50/40 md:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_auto] md:items-center"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink">{c.name}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {humanize(c.campaignKind)} · {humanize(c.objective)} · {advertiser.kind} advertiser
                  </p>
                </div>
                <div className="text-sm text-ink-soft">
                  <p>{pricingSummary(c)}</p>
                  <p className="text-xs text-muted">{c.placements.map(humanize).join(", ") || "No placements"}</p>
                </div>
                <div className="text-sm text-ink-soft">
                  <p>Starts {formatDateTime(c.startsAt, c.timezone)}</p>
                  <p className="text-xs text-muted">Submitted {formatDateTime(c.updatedAt)}</p>
                </div>
                <div className="flex items-center gap-3 md:justify-end">
                  <Badge tone="warning">
                    {pendingCreatives} {pendingCreatives === 1 ? "creative" : "creatives"}
                  </Badge>
                  <span className="text-sm font-semibold text-brand-700">Review →</span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
