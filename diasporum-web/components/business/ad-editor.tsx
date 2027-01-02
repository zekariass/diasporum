import type { CampaignView } from "@/lib/ads/types";
import { signedIn, viewerTimezone, type Account } from "@/lib/business/access";
import { draftFromCampaign, editableAd, newAdDraft, type AdAudience } from "@/lib/business/ad-input";
import { placeNames, type AdListing } from "@/lib/business/ad-listings";
import { amountChoices, amountLimits, inCountry, type AdKind } from "@/lib/business/ads";
import * as api from "@/lib/business/api";
import type { Place } from "@/lib/business/types";
import { AdForm } from "./ad-form";
import { Card, Empty, Notice } from "./ui";

/** Loads what the ad form needs: the price here, the places to choose from and the words for the button. */
export async function AdEditor({ account, kind, sourceId, listing, campaign }: {
  account: Account;
  kind: AdKind;
  sourceId: string;
  listing: AdListing | null;
  campaign: CampaignView | null;
}) {
  const ad = campaign && editableAd(campaign);
  const [pricing, countries, mine, labels, names, timezone] = await Promise.all([
    signedIn(api.adPricing), signedIn(api.countries), signedIn(api.myCommunities), signedIn(api.adButtons),
    campaign ? placeNames([campaign], true) : new Map<string, string>(), viewerTimezone(),
  ]);
  const rate = pricing.rates.find((r) => r.chargeModel === "CPM");
  if (!rate) {
    return (
      <Card flush>
        <Empty title="Ads can't be bought in your country yet">Prices follow the country on your profile in the Diasporum app.</Empty>
      </Card>
    );
  }
  const communities = mine.map((c): Place => ({ id: c.communityId, name: c.communityName }));
  const home = listing && (await startingPlace(listing, countries, communities));
  const start = campaign && ad
    ? draftFromCampaign(campaign, ad, names)
    : newAdDraft({
      title: listing?.title ?? "", button: kind.buttons[0], rate, timezone, now: new Date(),
      audience: home?.audience ?? "DESTINATION_COUNTRY", places: home ? [home.place] : [],
    });
  const planned = campaign?.budgetLimitMinor ?? 0;
  const country = countries.find((c) => c.id === listing?.countryId)?.name;
  const codes: readonly string[] = ad?.callToActionCode ? [...new Set([...kind.buttons, ad.callToActionCode])] : kind.buttons;
  return (
    <>
      {listing?.problem && <Notice tone="amber">{listing.problem}</Notice>}
      <AdForm
        // Starts again from what was saved after every save.
        key={campaign ? JSON.stringify(start) : sourceId}
        account={account.id}
        campaignId={campaign?.id ?? null}
        source={{ type: kind.type, id: sourceId }}
        start={start}
        buttons={codes.flatMap((code) => labels.find((l) => l.code === code) ?? [])}
        countries={countries}
        communities={communities}
        reach={reach(kind, country)}
        price={{ chargeModel: "CPM", rateMinor: rate.rateMinor, currencyCode: rate.currencyCode }}
        amounts={amountChoices("CPM", rate.rateMinor, amountLimits("CPM", rate.rateMinor), campaign?.currencyCode === rate.currencyCode ? planned : 0)}
      />
    </>
  );
}

/** The ad starts out for everyone who can open what it shows. */
async function startingPlace(listing: AdListing, countries: Place[], communities: Place[]): Promise<{ audience: AdAudience; place: Place } | null> {
  const { countryId, communityId } = listing;
  const country = countries.find((c) => c.id === countryId);
  if (country) return { audience: "DESTINATION_COUNTRY", place: country };
  if (!communityId) return null;
  const place = communities.find((c) => c.id === communityId) ?? (await signedIn(() => api.community(communityId)));
  return { audience: "COMMUNITY", place: { id: place.id, name: place.name } };
}

/** The backend never shows an ad to people who couldn't open what it is for. */
function reach(kind: AdKind, country: string | undefined): string {
  const shown = `${kind.shown}, marked as an ad.`;
  if (kind.kind === "post") return `${shown} Only people who can see the post itself see the ad.`;
  if (kind.kind === "product") return `${shown} Only people who live where your shop sells this product can see it.`;
  return `${shown} Only people who live in ${country ? inCountry(country) : "the same country"} can open this ${kind.noun}, so only they see the ad.`;
}
