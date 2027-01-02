import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { changeAd, deleteAd } from "@/app/business/[account]/ads/actions";
import { ActionForm } from "@/components/business/action-form";
import { NotYourRole } from "@/components/business/no-shop";
import { CountChart } from "@/components/business/series-charts";
import { Card, Notice, PRIMARY, PageBody, PageHeader, PageSkeleton, RangeHeading, SECONDARY, ShareBar, Status } from "@/components/business/ui";
import type { CampaignView } from "@/lib/ads/types";
import { managesAds, requireAccount, requireCampaign, signedIn } from "@/lib/business/access";
import { editableAd } from "@/lib/business/ad-input";
import { findListing, placeNames } from "@/lib/business/ad-listings";
import { adMoney, audienceText, campaignBudget, campaignStatus, clickShare, hasRun, kindOfType, liveCreatives, metricRange, metricSeries, priceText } from "@/lib/business/ads";
import * as api from "@/lib/business/api";
import { count, eventWhen } from "@/lib/business/format";
import { zoneName } from "@/lib/business/event-time";
import { problemText } from "@/lib/business/messages";
import { accountPath, param, safeTimezone } from "@/lib/business/paths";
import { parseDays } from "@/lib/business/series";

export const metadata: Metadata = { title: "Ad" };

type Props = PageProps<"/business/[account]/ads/[campaignId]">;

export default function AdPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Ad {...props} />
    </Suspense>
  );
}

async function Ad({ params, searchParams }: Props) {
  const { account: accountId, campaignId } = await params;
  const account = await requireAccount(accountId);
  if (!managesAds(account)) return <NotYourRole title="Ad" what="ads" />;
  const query = await searchParams;
  const campaign = await requireCampaign(account, campaignId);
  const days = parseDays(param(query.days));
  const now = new Date();
  // Views are kept by the days of the ad's own timezone.
  const timezone = safeTimezone(campaign.timezone);
  const ran = hasRun(campaign);
  const range = metricRange(days, timezone, now);

  const [ad, ...others] = liveCreatives(campaign);
  const kind = kindOfType(ad?.sourceType ?? null);
  const [names, metrics, listing, buttons] = await Promise.all([
    placeNames([campaign]),
    ran ? signedIn(() => api.campaignMetrics(campaign.id, range)) : [],
    kind && ad?.sourceId ? findListing(account, kind, ad.sourceId) : null,
    signedIn(api.adButtons),
  ]);
  const look = campaignStatus(campaign, now);
  const budget = campaignBudget(campaign);
  const amount = (minor: number) => adMoney(minor, campaign.currencyCode);
  const button = buttons.find((b) => b.code === ad?.callToActionCode)?.label;
  const page = (name = "") => accountPath(account.id, `ads/${campaign.id}${name}`);

  return (
    <>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2.5">{campaign.name} <Status look={look} /></span>}
        description={audienceText(campaign.targets, names)}
        back={{ href: accountPath(account.id, "ads"), label: "All ads" }}
      >
        <Actions campaign={campaign} page={page} now={now} ready={ad !== undefined} />
      </PageHeader>
      <PageBody>
        <Result campaign={campaign} saved={param(query.saved)} unsent={param(query.unsent)} paid={param(query.paid)} />
        <NextStep campaign={campaign} now={now} />
        {["DRAFT", "REJECTED"].includes(campaign.status) && listing?.problem && <Notice tone="amber">{listing.problem}</Notice>}

        {ran && (
          <>
            <RangeHeading title="How it does" days={days} href={(d) => accountPath(account.id, `ads/${campaign.id}`, { days: d })} />
            <div className="grid gap-5 xl:grid-cols-2">
              <div className="min-w-0"><CountChart heading="Views" series={metricSeries(metrics, days, range.to, (m) => m.impressions)} days={days} one="view" /></div>
              <div className="min-w-0"><CountChart heading="Clicks" series={metricSeries(metrics, days, range.to, (m) => m.clicks)} days={days} one="click" /></div>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-start gap-5">
          <Card title="Money" className="flex-[1_1_300px]">
            {ran && <Row label="Views">{count(campaign.totalImpressions)}</Row>}
            {ran && <Row label="Clicks">{[count(campaign.totalClicks), clickShare(campaign)].filter(Boolean).join(", ")}</Row>}
            <Row label="Price">{priceText(campaign)}</Row>
            {budget !== null && campaign.chargeModel !== "FLAT" && <Row label="Budget">{amount(budget)}</Row>}
            <Row label="Paid in">{amount(campaign.fundedMinor)}</Row>
            <Row label="Spent">{amount(campaign.totalSpendMinor)}</Row>
            {campaign.fundedMinor > 0 && (
              <div className="pt-2"><ShareBar part={campaign.totalSpendMinor} whole={campaign.fundedMinor} /></div>
            )}
          </Card>
          <Card title="The ad" className="flex-[2_1_340px]">
            {ad ? (
              <>
                {kind && <Row label={kind.label}>{listing?.title ?? "Not available any more"}</Row>}
                <Row label="Headline">{ad.headline ?? listing?.title ?? "None"}</Row>
                {ad.primaryText && <Row label="Text">{ad.primaryText}</Row>}
                {button && <Row label="Button">{button}</Row>}
                {ad.status === "REJECTED" && ad.rejectionReason && ad.rejectionReason !== campaign.rejectionReason && <Row label="Not approved">{ad.rejectionReason}</Row>}
                {others.length > 0 && <Row label="More versions">{count(others.length)}</Row>}
              </>
            ) : <p className="text-sm text-muted">This ad has nothing to show yet. Finish it in the app.</p>}
            <Row label="Runs">
              {eventWhen(campaign.startsAt, campaign.endsAt, timezone, now)} ({zoneName(timezone)} time)
            </Row>
          </Card>
        </div>
        <Ending campaign={campaign} account={account.id} />
      </PageBody>
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2 text-sm">
      <span className="shrink-0 text-ink-soft">{label}</span>
      <span className="min-w-0 whitespace-pre-line text-right tabular-nums text-ink [overflow-wrap:anywhere]">{children}</span>
    </div>
  );
}

const over = (c: CampaignView, now: Date) => new Date(c.endsAt) <= now;

function Actions({ campaign: c, page, now, ready }: { campaign: CampaignView; page: (name?: string) => string; now: Date; ready: boolean }) {
  const change = (to: "submit" | "withdraw" | "pause" | "resume", label: string, busy: string, primary = false) => (
    <ActionForm key={to} action={changeAd.bind(null, c.id, to)} label={label} busy={busy} primary={primary} />
  );
  const free = c.benefitFeatureKey === "POST_BOOST_FREE";
  const pay = (primary: boolean) => !free && !over(c, now) && <Link href={page("/funds")} className={primary ? PRIMARY : SECONDARY}>Add funds</Link>;
  // A fixed fee is paid once.
  const more = c.chargeModel !== "FLAT" && pay(false);
  switch (c.status) {
    case "DRAFT":
    case "REJECTED":
      return (
        <>
          {editableAd(c) && <Link href={page("/edit")} className={SECONDARY}>Edit ad</Link>}
          {ready && change("submit", c.status === "DRAFT" ? "Send for review" : "Send again", "Sending…", true)}
        </>
      );
    case "PENDING_REVIEW": return change("withdraw", free ? "Cancel the boost" : "Take it back", "Taking back…");
    case "PENDING_PAYMENT": return pay(true);
    case "ACTIVE": return <>{more}{change("pause", "Pause", "Pausing…")}</>;
    case "PAUSED": return <>{more}{!over(c, now) && change("resume", "Resume", "Resuming…", true)}</>;
    case "BUDGET_EXHAUSTED": return pay(true);
    default: return null;
  }
}

/** What the last save, or the payment that led here, did. Only said when the ad agrees with the address. */
function Result({ campaign: c, saved, unsent, paid }: { campaign: CampaignView; saved: string; unsent: string; paid: string }) {
  if (/^[A-Z][A-Z0-9_]{2,60}$/.test(unsent) && c.status === "DRAFT") {
    return <Notice tone="amber" role="status">Saved, but not sent. {problemText({ code: unsent })}</Notice>;
  }
  if (saved === "sent" && !["DRAFT", "REJECTED"].includes(c.status)) return <Notice tone="green" role="status">Your ad was sent.</Notice>;
  if (saved === "yes" && c.status === "DRAFT") return <Notice tone="green" role="status">Saved as a draft.</Notice>;
  if (paid === "yes" && c.fundedMinor > 0) {
    return (
      <Notice tone="green" role="status">
        Payment received.{c.status === "ACTIVE" ? " The ad runs on the dates you chose." : c.status === "PAUSED" ? " The ad is still paused." : ""}
      </Notice>
    );
  }
  if (paid === "waiting") {
    return <Notice tone="amber" role="status">We don&apos;t have your payment yet. If you paid, it shows up here within a few minutes. You don&apos;t need to pay again.</Notice>;
  }
  if (paid === "no") return <Notice tone="red" role="status">The payment didn&apos;t go through, so nothing was added. You can try again.</Notice>;
  return null;
}

function NextStep({ campaign: c, now }: { campaign: CampaignView; now: Date }) {
  const left = c.fundedMinor - c.totalSpendMinor;
  switch (c.status) {
    case "DRAFT":
      return <Notice>Only your team sees this draft. Send it for review when it is ready.{editableAd(c) ? "" : " To change it, open it in the app."}</Notice>;
    case "PENDING_REVIEW":
      return <Notice>Diasporum is checking this ad. You pay once it is approved. Take it back if you want to change something.</Notice>;
    case "REJECTED":
      return <Notice tone="red">{c.rejectionReason ? `Not approved: ${c.rejectionReason}` : "This ad wasn't approved."} {editableAd(c) ? "Change it and send it again." : "Change it in the app and send it again."}</Notice>;
    case "PENDING_PAYMENT":
      return over(c, now)
        ? <Notice tone="amber">This ad was approved, but its dates have passed. Start a new one.</Notice>
        : <Notice tone="green">Approved. The ad starts once you add funds.</Notice>;
    case "BUDGET_EXHAUSTED":
      return <Notice tone="amber">The money is used up, so the ad has stopped.{over(c, now) || c.benefitFeatureKey === "POST_BOOST_FREE" ? "" : " Add funds to show it again."}</Notice>;
    case "COMPLETED":
    case "CANCELLED":
      return c.chargeModel !== "FLAT" && left > 0 && c.benefitFeatureKey === null
        ? <Notice>{adMoney(left, c.currencyCode)} wasn&apos;t spent. Contact Diasporum to get it back.</Notice>
        : null;
    default:
      return null;
  }
}

/** Deleting a draft, or stopping an ad for good. */
function Ending({ campaign: c, account }: { campaign: CampaignView; account: string }) {
  if (["COMPLETED", "CANCELLED"].includes(c.status)) return null;
  const draft = c.status === "DRAFT" && c.fundedMinor === 0;
  return (
    <details>
      <summary className="w-fit cursor-pointer text-sm font-semibold text-rose-700">{draft ? "Delete this draft" : "Stop this ad for good"}</summary>
      <ActionForm
        action={draft ? deleteAd.bind(null, account, c.id) : changeAd.bind(null, c.id, "cancel")}
        label={draft ? "Delete draft" : "Stop ad"}
        busy={draft ? "Deleting…" : "Stopping…"}
        className="mt-3"
      >
        <p className="text-sm text-ink-soft">
          This can&apos;t be undone.{draft || c.fundedMinor <= c.totalSpendMinor ? "" : " Money that wasn't spent isn't paid back by itself. Contact Diasporum about it."}
        </p>
      </ActionForm>
    </details>
  );
}
