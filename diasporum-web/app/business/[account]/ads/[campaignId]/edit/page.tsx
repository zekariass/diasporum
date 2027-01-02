import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AdEditor } from "@/components/business/ad-editor";
import { NotYourRole } from "@/components/business/no-shop";
import { Notice, PageBody, PageHeader, PageSkeleton } from "@/components/business/ui";
import { managesAds, requireAccount, requireCampaign } from "@/lib/business/access";
import { editableAd } from "@/lib/business/ad-input";
import { findListing } from "@/lib/business/ad-listings";
import { kindOfType } from "@/lib/business/ads";
import { accountPath } from "@/lib/business/paths";

export const metadata: Metadata = { title: "Edit ad" };

type Props = PageProps<"/business/[account]/ads/[campaignId]/edit">;

export default function EditAdPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditAd {...props} />
    </Suspense>
  );
}

async function EditAd({ params }: Props) {
  const { account: accountId, campaignId } = await params;
  const account = await requireAccount(accountId);
  if (!managesAds(account)) return <NotYourRole title="Edit ad" what="ads" />;
  const campaign = await requireCampaign(account, campaignId);
  const back = accountPath(account.id, `ads/${campaign.id}`);
  const ad = editableAd(campaign);
  const kind = kindOfType(ad?.sourceType ?? null);
  // Sent, or made in the app in a way this form doesn't know: its page says what can be done.
  if (!ad || !kind) redirect(back);
  const listing = await findListing(account, kind, ad.sourceId);
  return (
    <>
      <PageHeader title="Edit ad" description={listing ? `For ${listing.title}` : undefined} back={{ href: back, label: "Back to ad" }} />
      <PageBody>
        {!listing && <Notice tone="amber">This {kind.noun} can&apos;t be found any more. Start a new ad for something else.</Notice>}
        <AdEditor account={account} kind={kind} sourceId={ad.sourceId} listing={listing} campaign={campaign} />
      </PageBody>
    </>
  );
}
