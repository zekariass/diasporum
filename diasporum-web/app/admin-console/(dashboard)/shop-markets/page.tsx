import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { MarketForm } from "@/components/console/market-form";
import { ApiProblem, Badge, EmptyState, PageHeader, SkeletonRows } from "@/components/console/ui";
import { humanize, type Tone } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { getMarkets } from "@/lib/shop-finance/api";

export const metadata: Metadata = { title: "Shop markets" };

const STATUS_TONE: Record<string, Tone> = { ACTIVE: "success", BROWSING_ONLY: "info", DISABLED: "neutral", SUSPENDED: "danger" };

export default function ShopMarketsPage() {
  return (
    <>
      <PageHeader
        title="Shop markets"
        description="Per-country shop settings: whether buying and selling are open, which currencies are offered, and who is liable for tax on orders."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Markets />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Markets() {
  const result = await adminLoad(getMarkets);
  if (!result.ok) return <ApiProblem error={result.error} />;
  if (result.data.length === 0) return <EmptyState title="No markets configured" />;
  return (
    <ul className="space-y-4">
      {result.data.map((m) => (
        <li key={m.countryId}>
          <details className="group rounded-2xl border border-line bg-white" open={m.marketStatus === "ACTIVE" ? false : undefined}>
            <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-5 py-4">
              <span className="text-[15px] font-semibold text-ink">
                {m.countryName} <span className="font-normal text-muted">({m.iso2})</span>
              </span>
              <Badge tone={STATUS_TONE[m.marketStatus] ?? "neutral"}>{humanize(m.marketStatus)}</Badge>
              <span className="text-xs text-muted">
                {m.defaultCurrency ?? "no currency"} · tax liability:{" "}
                {m.taxLiableParty ? humanize(m.taxLiableParty) : "automatic"}
              </span>
            </summary>
            <div className="border-t border-line px-5 py-4">
              <MarketForm market={m} />
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}
