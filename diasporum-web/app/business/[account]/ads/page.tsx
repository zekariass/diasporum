import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { changeAd } from "@/app/business/[account]/ads/actions";
import { ActionForm } from "@/components/business/action-form";
import { AdKinds } from "@/components/business/ad-kinds";
import { NotYourRole } from "@/components/business/no-shop";
import { CountChart } from "@/components/business/series-charts";
import { Card, Empty, PRIMARY, PageBody, PageHeader, PageSkeleton, Pager, RangeHeading, SECONDARY, ShareBar, Status } from "@/components/business/ui";
import type { CampaignView } from "@/lib/ads/types";
import { managesAds, requireAccount, signedIn, viewerTimezone } from "@/lib/business/access";
import { placeNames } from "@/lib/business/ad-listings";
import { adMoney, audienceText, campaignBudget, campaignStatus, clickShare, hasRun } from "@/lib/business/ads";
import * as api from "@/lib/business/api";
import { count, plural } from "@/lib/business/format";
import { accountPath, param, parsePage } from "@/lib/business/paths";
import { parseDays } from "@/lib/business/series";

export const metadata: Metadata = { title: "Ads" };

type Props = PageProps<"/business/[account]/ads">;

const PAGE_SIZE = 20;

export default function AdsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Ads {...props} />
    </Suspense>
  );
}

async function Ads({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  if (!managesAds(account)) return <NotYourRole title="Ads" what="ads" />;
  const query = await searchParams;
  const days = parseDays(param(query.days));
  const page = parsePage(param(query.page));
  const timezone = await viewerTimezone();

  const [all, report] = await signedIn(() => Promise.all([api.campaigns(), api.adReport(account.businessAccountId, { days, timezone })]));
  const campaigns = all.filter((c) => c.businessAccountId === account.businessAccountId);
  const shown = campaigns.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const names = await placeNames(shown);
  const now = new Date();
  const href = (change: Record<string, string | number | null>) => accountPath(account.id, "ads", { days: query.days ? days : null, page: page || null, ...change });

  return (
    <>
      <PageHeader title="Ads" description="Show your business to more people">
        <Link href={accountPath(account.id, "ads/new")} className={PRIMARY}>Create campaign</Link>
      </PageHeader>
      <PageBody>
        {campaigns.some(hasRun) && (
          <>
            <RangeHeading title="How your ads do" days={days} href={(d) => href({ days: d })} />
            <div className="grid gap-5 xl:grid-cols-2">
              <div className="min-w-0"><CountChart heading="Ad views" series={report.views} days={days} one="view" /></div>
              <div className="min-w-0"><CountChart heading="Ad clicks" series={report.clicks} days={days} one="click" /></div>
            </div>
          </>
        )}

        <Card flush>
          {shown.length === 0 ? (
            page > 0 ? (
              <Empty title="No more ads">
                <Link href={href({ page: null })} className="font-semibold text-brand-700 hover:underline">Show the newest ones</Link>
              </Empty>
            ) : (
              <Empty title="No ads yet">Pick something to advertise below. You choose who sees it and how much you spend.</Empty>
            )
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[13px] text-muted">
                  <th scope="col" className="py-3 pl-5 pr-2 font-medium">Campaign</th>
                  <th scope="col" className="hidden px-2 py-3 font-medium md:table-cell">Status</th>
                  <th scope="col" className="hidden px-2 py-3 text-right font-medium md:table-cell">Views</th>
                  <th scope="col" className="hidden px-2 py-3 text-right font-medium md:table-cell">Clicks</th>
                  <th scope="col" className="hidden py-3 pl-6 pr-2 font-medium xl:table-cell">Spent</th>
                  <th scope="col" className="py-3 pl-2 pr-5"><span className="sr-only">What you can do</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((c) => (
                  <CampaignRow key={c.id} campaign={c} account={account.id} audience={audienceText(c.targets, names)} now={now} />
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Pager label="Ad pages" page={page} size={PAGE_SIZE} total={campaigns.length} href={(p) => href({ page: p || null })} />

        <Card title="Start a new ad from">
          <AdKinds account={account.id} personal={account.businessAccountId === null} />
        </Card>
      </PageBody>
    </>
  );
}

function CampaignRow({ campaign: c, account, audience, now }: { campaign: CampaignView; account: string; audience: string; now: Date }) {
  const look = campaignStatus(c, now);
  const ran = hasRun(c);
  const budget = campaignBudget(c);
  const open = accountPath(account, `ads/${c.id}`);
  const none = <span className="whitespace-nowrap text-muted">None yet</span>;
  const spent = `${adMoney(c.totalSpendMinor, c.currencyCode)}${budget === null ? "" : ` of ${adMoney(budget, c.currencyCode)}`}`;
  return (
    <tr>
      <td className="py-3.5 pl-5 pr-2">
        <Link href={open} className="font-semibold leading-5 text-ink hover:underline">{c.name}</Link>
        <span className="block text-[13px] leading-[18px] text-ink-soft">{audience}</span>
        {/* The columns that don't fit on a phone. */}
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1.5 text-[13px] text-ink-soft md:hidden">
          <Status look={look} />
          {ran && `${plural(c.totalImpressions, "view")}, ${plural(c.totalClicks, "click")}`}
        </span>
      </td>
      <td className="hidden px-2 py-3.5 md:table-cell"><Status look={look} /></td>
      <td className="hidden px-2 py-3.5 text-right tabular-nums text-ink md:table-cell">{ran ? count(c.totalImpressions) : none}</td>
      <td className="hidden px-2 py-3.5 text-right tabular-nums text-ink md:table-cell">
        {ran ? <>{count(c.totalClicks)}<span className="block whitespace-nowrap text-[13px] leading-[18px] text-ink-soft">{clickShare(c)}</span></> : none}
      </td>
      <td className="hidden py-3.5 pl-6 pr-2 xl:table-cell">
        {ran ? (
          <div className="flex min-w-36 flex-col gap-1.5">
            <span className="tabular-nums text-ink">{spent}</span>
            {budget !== null && <ShareBar part={c.totalSpendMinor} whole={budget} />}
          </div>
        ) : none}
      </td>
      <td className="py-3.5 pl-2 pr-5">
        <div className="flex justify-end">
          <RowAction campaign={c} open={open} />
        </div>
      </td>
    </tr>
  );
}

/** The one thing an ad most likely needs now. */
function RowAction({ campaign: c, open }: { campaign: CampaignView; open: string }) {
  if (c.status === "ACTIVE") return <ActionForm action={changeAd.bind(null, c.id, "pause")} label="Pause" busy="Pausing…" className="items-end" />;
  if (c.status === "PAUSED") return <ActionForm action={changeAd.bind(null, c.id, "resume")} label="Resume" busy="Resuming…" className="items-end" />;
  const pay = c.status === "PENDING_PAYMENT" || (c.status === "BUDGET_EXHAUSTED" && c.benefitFeatureKey !== "POST_BOOST_FREE");
  return pay ? <Link href={`${open}/funds`} className={SECONDARY}>Add funds</Link> : <Link href={open} aria-label={`View ${c.name}`} className={SECONDARY}>View</Link>;
}
