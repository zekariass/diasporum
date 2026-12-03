import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { ReviewPanel } from "@/components/console/review-panel";
import { ApiProblem, Badge, Facts, Mono, Notice, PageHeader, Panel, SkeletonRows } from "@/components/console/ui";
import { getCampaign, getCampaignLedger } from "@/lib/ads/api";
import {
  advertiserLabel,
  formatCount,
  formatDateTime,
  formatMinor,
  humanize,
  statusMeta,
} from "@/lib/ads/format";
import type { CampaignView, CreativeView, LedgerEntryView, TargetView } from "@/lib/ads/types";
import { adminLoad, type AdminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import { resolveTargetLabels, type TargetLabels } from "@/lib/taxonomy/api";

export const metadata: Metadata = { title: "Campaign review" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function CampaignReviewPage({ params }: PageProps<"/admin-console/ads/[campaignId]">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Campaign" />
          <div className="px-5 py-8 sm:px-8">
            <SkeletonRows rows={4} />
          </div>
        </>
      }
    >
      <AdminOnly>
        <CampaignReview params={params} />
      </AdminOnly>
    </Suspense>
  );
}

async function CampaignReview({ params }: Pick<PageProps<"/admin-console/ads/[campaignId]">, "params">) {
  const { campaignId } = await params;
  if (!UUID.test(campaignId)) notFound();

  const crumbs = [{ label: "Ad review", href: consolePath("/ads") }];
  const [campaignResult, ledgerResult] = await Promise.all([
    adminLoad(() => getCampaign(campaignId)),
    adminLoad(() => getCampaignLedger(campaignId)),
  ]);

  if (!campaignResult.ok) {
    return (
      <>
        <PageHeader title="Campaign" crumbs={crumbs} />
        <div className="px-5 py-8 sm:px-8">
          <ApiProblem error={campaignResult.error} notFoundLabel="This campaign" />
        </div>
      </>
    );
  }

  const c = campaignResult.data;
  const labels = await resolveTargetLabels({
    countryIds: c.targets.flatMap((t) => (t.countryId ? [t.countryId] : [])),
    communityIds: c.targets.flatMap((t) => (t.communityId ? [t.communityId] : [])),
    interestIds: c.targets.flatMap((t) => (t.interestId ? [t.interestId] : [])),
  });
  const status = statusMeta(c.status);
  const reviewable = c.status === "PENDING_REVIEW";

  return (
    <>
      <PageHeader
        crumbs={crumbs}
        title={c.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span>
              {humanize(c.campaignKind)} · {humanize(c.objective)} · created {formatDateTime(c.createdAt)}
            </span>
          </span>
        }
      />

      <div className="grid gap-6 px-5 py-8 sm:px-8 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          {c.description && (
            <Panel title="Description">
              <p className="whitespace-pre-line text-sm text-ink-soft">{c.description}</p>
            </Panel>
          )}
          <Creatives creatives={c.creatives} />
          <Targeting campaign={c} labels={labels} />
          <Budget campaign={c} />
          <Schedule campaign={c} />
          <Ledger result={ledgerResult} currency={c.currencyCode} />
        </div>

        <aside className="space-y-6 xl:sticky xl:top-6 xl:self-start">
          <Panel title="Decision">
            {reviewable ? (
              <ReviewPanel campaignId={c.id} campaignName={c.name} />
            ) : (
              <div className="space-y-3 text-sm">
                <p className="text-ink-soft">
                  This campaign is <span className="font-semibold text-ink">{status.label.toLowerCase()}</span> and
                  is not awaiting review.
                </p>
                {c.rejectionReason && (
                  <Notice tone="danger">
                    <p className="text-xs font-semibold uppercase tracking-wide">Rejection reason</p>
                    <p className="mt-1 whitespace-pre-line">{c.rejectionReason}</p>
                  </Notice>
                )}
              </div>
            )}
          </Panel>
          <Panel title="Advertiser">
            <Advertiser campaign={c} />
          </Panel>
        </aside>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ sections */

function Creatives({ creatives }: { creatives: CreativeView[] }) {
  return (
    <Panel title={`Creatives (${creatives.length})`}>
      {creatives.length === 0 ? (
        <p className="text-sm text-muted">No creatives attached.</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {creatives.map((cr) => (
            <CreativeCard key={cr.id} creative={cr} />
          ))}
        </div>
      )}
    </Panel>
  );
}

function CreativeCard({ creative: cr }: { creative: CreativeView }) {
  const status =
    cr.status === "APPROVED" ? "success" : cr.status === "REJECTED" ? "danger" : cr.status === "PENDING_REVIEW" ? "warning" : "neutral";
  const images = [...cr.assets].sort((a, b) => a.displayOrder - b.displayOrder);
  const hero = images.find((a) => a.url && a.role !== "PRIMARY_VIDEO" && a.role !== "LOGO");
  const video = images.find((a) => a.url && a.role === "PRIMARY_VIDEO");

  return (
    <article className="overflow-hidden rounded-xl border border-line">
      <div className="relative aspect-[16/9] bg-slate-100">
        {video?.url ? (
          <video src={video.url} controls preload="metadata" className="size-full object-cover" />
        ) : hero?.url ? (
          // Short-lived signed R2 URLs: not cacheable by next/image, served as-is.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={hero.url} alt={cr.headline ?? "Ad creative"} referrerPolicy="no-referrer" className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center text-xs text-muted">
            {cr.assets.length ? "Media unavailable" : cr.sourceType ? `Promoted ${humanize(cr.sourceType).toLowerCase()}` : "No media"}
          </div>
        )}
        <span className="absolute left-2 top-2">
          <Badge tone={status}>{humanize(cr.status)}</Badge>
        </span>
      </div>
      <div className="space-y-2 p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">
          {humanize(cr.format)} · {humanize(cr.creativeType)}
          {cr.languageCode ? ` · ${cr.languageCode.toUpperCase()}` : ""}
        </p>
        {cr.headline && <h3 className="font-semibold text-ink">{cr.headline}</h3>}
        {cr.primaryText && <p className="whitespace-pre-line text-sm text-ink-soft">{cr.primaryText}</p>}
        {cr.description && <p className="text-sm text-muted">{cr.description}</p>}
        {(cr.callToActionCode || cr.callToActionUrl) && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-sm">
            {cr.callToActionCode && <Badge tone="info">{humanize(cr.callToActionCode)}</Badge>}
            {cr.callToActionUrl && (
              <a
                href={cr.callToActionUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="min-w-0 break-all text-brand-700 underline underline-offset-2"
              >
                {cr.callToActionUrl}
              </a>
            )}
          </div>
        )}
        {cr.sourceType && cr.sourceId && (
          <p className="text-xs text-muted">
            Promotes {humanize(cr.sourceType).toLowerCase()} <Mono>{cr.sourceId}</Mono>
          </p>
        )}
        {cr.rejectionReason && <Notice tone="danger">{cr.rejectionReason}</Notice>}
      </div>
    </article>
  );
}

function targetName(t: TargetView, labels: TargetLabels): { name: string; known: boolean } {
  const lookup = (map: Map<string, string>, id: string | null) =>
    id && map.has(id) ? { name: map.get(id)!, known: true } : { name: id ?? "—", known: false };
  switch (t.dimension) {
    case "COMMUNITY":
      return lookup(labels.communities, t.communityId);
    case "INTEREST":
      return lookup(labels.interests, t.interestId);
    default:
      return lookup(labels.countries, t.countryId);
  }
}

function Targeting({ campaign: c, labels }: { campaign: CampaignView; labels: TargetLabels }) {
  const dims = ["COMMUNITY", "ORIGIN_COUNTRY", "DESTINATION_COUNTRY", "INTEREST"] as const;
  return (
    <Panel title="Targeting">
      <div className="space-y-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Placements</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {c.placements.length ? (
              c.placements.map((p) => <Badge key={p}>{humanize(p)}</Badge>)
            ) : (
              <span className="text-sm text-muted">None</span>
            )}
          </div>
        </div>
        {c.targets.length === 0 ? (
          <p className="text-sm text-ink-soft">No audience restrictions — eligible for every community.</p>
        ) : (
          <dl className="grid gap-4 sm:grid-cols-2">
            {dims.map((dim) => {
              const rows = c.targets.filter((t) => t.dimension === dim);
              if (!rows.length) return null;
              return (
                <div key={dim}>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted">{humanize(dim)}</dt>
                  <dd className="mt-2 flex flex-wrap gap-2">
                    {rows.map((t) => {
                      const { name, known } = targetName(t, labels);
                      return (
                        <Badge key={t.id} tone={t.mode === "EXCLUDE" ? "danger" : "success"}>
                          {t.mode === "EXCLUDE" ? "Exclude " : ""}
                          {known ? name : <span className="font-mono">{name}</span>}
                        </Badge>
                      );
                    })}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
        <p className="text-xs text-muted">Targeting is evaluated against the viewer&apos;s browsing community.</p>
      </div>
    </Panel>
  );
}

function Budget({ campaign: c }: { campaign: CampaignView }) {
  const money = (v: number | null) => formatMinor(v, c.currencyCode);
  const items =
    c.pricingModel === "FIXED_FEE"
      ? [
          { label: "Pricing", value: "Fixed fee (flat)" },
          { label: "Fee", value: money(c.fixedFeeAmountMinor) },
        ]
      : [
          { label: "Pricing", value: `Prepaid budget · ${c.chargeModel}` },
          { label: c.chargeModel === "CPM" ? "Bid per 1,000 impressions" : "Bid per click", value: money(c.bidAmountMinor) },
          { label: "Total budget", value: money(c.budgetLimitMinor) },
          { label: "Daily cap", value: c.dailyBudgetLimitMinor === null ? "None" : money(c.dailyBudgetLimitMinor) },
        ];
  return (
    <Panel title="Budget & pricing" aside={<span className="text-xs font-semibold text-muted">{c.currencyCode}</span>}>
      <Facts
        items={[
          ...items,
          { label: "Funded", value: money(c.fundedMinor) },
          { label: "Available to deliver", value: money(c.availableMinor) },
          { label: "Spend to date", value: money(c.totalSpendMinor) },
          {
            label: "Delivery to date",
            value: `${formatCount(c.totalImpressions)} impressions · ${formatCount(c.totalClicks)} clicks`,
          },
        ]}
      />
    </Panel>
  );
}

function Schedule({ campaign: c }: { campaign: CampaignView }) {
  return (
    <Panel title="Schedule & frequency">
      <Facts
        items={[
          { label: "Starts", value: formatDateTime(c.startsAt, c.timezone) },
          { label: "Ends", value: formatDateTime(c.endsAt, c.timezone) },
          { label: "Timezone", value: c.timezone },
          {
            label: "Frequency cap",
            value:
              c.frequencyCapCount && c.frequencyCapWindowHours
                ? `${c.frequencyCapCount} per viewer per ${c.frequencyCapWindowHours}h`
                : "None",
          },
        ]}
      />
    </Panel>
  );
}

function Ledger({
  result,
  currency,
}: {
  result: AdminLoad<LedgerEntryView[]>;
  currency: string;
}) {
  return (
    <Panel title="Funding ledger">
      {!result.ok ? (
        <ApiProblem error={result.error} />
      ) : result.data.length === 0 ? (
        <p className="text-sm text-muted">No funding recorded yet.</p>
      ) : (
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-5 py-2 font-medium">When</th>
                <th className="px-5 py-2 font-medium">Entry</th>
                <th className="px-5 py-2 text-right font-medium">Amount</th>
                <th className="px-5 py-2 font-medium">Reference / reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {result.data.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap px-5 py-2.5 text-ink-soft">{formatDateTime(e.createdAt)}</td>
                  <td className="px-5 py-2.5">{humanize(e.entryType)}</td>
                  <td className="px-5 py-2.5 text-right font-medium tabular-nums">{formatMinor(e.amountMinor, e.currencyCode || currency)}</td>
                  <td className="px-5 py-2.5 text-ink-soft">{e.reference ?? e.reason ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function Advertiser({ campaign: c }: { campaign: CampaignView }) {
  const advertiser = advertiserLabel(c);
  return (
    <Facts
      items={[
        { label: "Type", value: advertiser.kind },
        { label: advertiser.kind === "Business" ? "Business account" : "User", value: advertiser.id ? <Mono>{advertiser.id}</Mono> : "—" },
        { label: "Campaign id", value: <Mono>{c.id}</Mono> },
        { label: "Last updated", value: formatDateTime(c.updatedAt) },
      ]}
    />
  );
}
