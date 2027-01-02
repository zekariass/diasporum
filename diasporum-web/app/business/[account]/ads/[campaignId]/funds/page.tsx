import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdFunds } from "@/components/business/ad-funds";
import { NotYourRole } from "@/components/business/no-shop";
import { Card, Empty, Notice, PageBody, PageHeader, PageSkeleton, SECONDARY } from "@/components/business/ui";
import { managesAds, requireAccount, requireCampaign, signedIn } from "@/lib/business/access";
import { placeNames } from "@/lib/business/ad-listings";
import { amountChoices, audienceText, priceText } from "@/lib/business/ads";
import * as api from "@/lib/business/api";
import { problemText } from "@/lib/business/messages";
import { accountPath, param } from "@/lib/business/paths";

export const metadata: Metadata = { title: "Add funds" };

type Props = PageProps<"/business/[account]/ads/[campaignId]/funds">;

const SAYS: Record<string, string> = {
  PENDING_PAYMENT: "is approved and ready to start",
  ACTIVE: "is running",
  PAUSED: "is paused",
  BUDGET_EXHAUSTED: "has used up its budget",
};

export default function AddFundsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AddFunds {...props} />
    </Suspense>
  );
}

async function AddFunds({ params, searchParams }: Props) {
  const { account: accountId, campaignId } = await params;
  const account = await requireAccount(accountId);
  if (!managesAds(account)) return <NotYourRole title="Add funds" what="ads" />;
  const campaign = await requireCampaign(account, campaignId);
  const [funding, names, query] = await Promise.all([signedIn(() => api.adFunding(campaign.id)), placeNames([campaign]), searchParams]);
  // A transfer the person makes themselves needs the app, which shows the account and checks the receipt.
  const methods = funding.methods.filter((m) => !m.requiresManualVerification);
  const says = campaign.status === "ACTIVE" && new Date(campaign.startsAt) > new Date() ? "starts soon" : SAYS[campaign.status];
  return (
    <>
      <PageHeader title="Add funds" description={says ? `${campaign.name} ${says}` : campaign.name}>
        <Link href={accountPath(account.id, `ads/${campaign.id}`)} className={SECONDARY}>Back to ad</Link>
      </PageHeader>
      <PageBody>
        {param(query.cancelled) === "1" && funding.fundable && <Notice role="status">You left the payment page, so nothing was charged.</Notice>}
        {!funding.fundable || methods.length === 0 ? (
          <Card flush>
            <Empty title="You can't add funds here">
              {funding.fundable || funding.reason === "AD_NO_PAYMENT_METHOD"
                ? "Paying on the website isn't possible in your country yet. Open this ad in the Diasporum app and choose Add funds."
                : problemText({ code: funding.reason ?? "AD_CAMPAIGN_NOT_FUNDABLE" })}
            </Empty>
          </Card>
        ) : (
          <AdFunds
            campaignId={campaign.id}
            name={campaign.name}
            audience={audienceText(campaign.targets, names)}
            priceWords={priceText(campaign)}
            price={{ chargeModel: campaign.chargeModel, rateMinor: campaign.bidAmountMinor, currencyCode: funding.currencyCode }}
            planned={funding.amountDueMinor}
            limits={{ min: funding.minAmountMinor, max: funding.maxAmountMinor }}
            choices={amountChoices(campaign.chargeModel, campaign.bidAmountMinor, { min: funding.minAmountMinor, max: funding.maxAmountMinor }, funding.amountDueMinor)}
            methods={methods}
          />
        )}
      </PageBody>
    </>
  );
}
