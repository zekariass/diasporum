import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { ApiProblem, EmptyState, PageHeader, SkeletonRows } from "@/components/console/ui";
import { BoostPackManager } from "@/components/console/boost-pack-manager";
import { RateCardManager } from "@/components/console/rate-card-manager";
import { getBoostPacks, getRateCards } from "@/lib/ads/api";
import { adminLoad } from "@/lib/console/access";
import { listActiveCountries } from "@/lib/taxonomy/api";

export const metadata: Metadata = { title: "Ad pricing" };

export default function AdPricingPage() {
  return (
    <>
      <PageHeader
        title="Ad pricing"
        description="Platform rate cards — what advertising costs per country and charge model. Advertisers never set prices: campaigns snapshot these rates, so changes apply only to campaigns saved afterwards. A country row overrides the global default for its charge model; models with no row at all are unavailable in that market."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Rates />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Rates() {
  const result = await adminLoad(async () => {
    const [cards, countries, packs] = await Promise.all([getRateCards(), listActiveCountries(), getBoostPacks()]);
    return { cards, countries, packs };
  });
  if (!result.ok) return <ApiProblem error={result.error} />;
  if (result.data.countries.length === 0) {
    return <EmptyState title="No active countries" body="Activate countries in taxonomy before configuring ad rates." />;
  }
  const { cards, countries, packs } = result.data;
  return (
    <>
      <RateCardManager cards={cards} countries={countries} />
      <BoostPackManager packs={packs} cards={cards} />
    </>
  );
}
