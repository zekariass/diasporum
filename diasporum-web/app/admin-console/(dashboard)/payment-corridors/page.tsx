import type { Metadata } from "next";
import { Suspense } from "react";
import { ActivationControl } from "@/components/console/activation-control";
import { AdminOnly } from "@/components/console/admin-only";
import { ApproveCorridorForm, CorridorForm } from "@/components/console/corridor-forms";
import { FilterBar } from "@/components/console/filter-bar";
import type { Option } from "@/components/console/route-form";
import { ApiProblem, Badge, EmptyState, Notice, PageHeader, Panel, SkeletonRows } from "@/components/console/ui";
import { formatDateTime, type Tone } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import {
  corridorImpact,
  corridorState,
  corridorWarnings,
  filterCorridors,
  parseCorridorFilters,
  type CorridorState,
} from "@/lib/payment-routes/describe";
import { getCorridors } from "@/lib/payment-routes/api";
import type { Corridor } from "@/lib/payment-routes/types";
import { getMarkets } from "@/lib/shop-finance/api";
import { listActiveCountries } from "@/lib/taxonomy/api";

export const metadata: Metadata = { title: "Payment corridors" };

const STATE_META: Record<CorridorState, { label: string; tone: Tone }> = {
  live: { label: "Active", tone: "success" },
  approved: { label: "Approved, inactive", tone: "info" },
  "awaiting-approval": { label: "Awaiting approval", tone: "warning" },
  "needs-fx": { label: "Needs conversion", tone: "danger" },
};

export default function PaymentCorridorsPage({ searchParams }: PageProps<"/admin-console/payment-corridors">) {
  return (
    <>
      <PageHeader
        title="Payment corridors"
        description="Permission for buyers in one country to pay sellers who are paid out in another. Sales inside one country need no corridor; every cross-border pair does, and each needs a compliance approval before it can be switched on."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Corridors searchParams={searchParams} />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Corridors({ searchParams }: Pick<PageProps<"/admin-console/payment-corridors">, "searchParams">) {
  const sp = await searchParams;
  const filters = parseCorridorFilters(sp);
  const result = await adminLoad(() => Promise.all([getCorridors(), listActiveCountries(), getMarkets()]));
  if (!result.ok) return <ApiProblem error={result.error} />;
  const [corridors, countryList, markets] = result.data;

  const countryOptions: Option[] = countryList.map((c) => ({ value: c.id, label: `${c.name} (${c.iso2})` }));
  const marketOptions: Option[] = markets.map((m) => ({ value: m.countryId, label: `${m.countryName} (${m.iso2})` }));
  const visible = filterCorridors(corridors, filters);
  const base = consolePath("/payment-corridors");
  const currencies = [...new Set(corridors.map((c) => c.transactionCurrency))].sort();

  return (
    <>
      <Notice tone="info">
        <p className="font-semibold">No conversion (no FX)</p>
        <p className="mt-1">
          Diasporum books no currency conversion. A corridor carries money in one currency from collection to payout, so its
          settlement currency must equal the purchase currency, and some provider account must settle that currency as it is.
          A corridor that would convert can&apos;t be activated. Corridors can&apos;t be edited: to change one, create a new
          corridor.
        </p>
      </Notice>

      <FilterBar
        action={base}
        clearHref={base}
        fields={[
          { name: "country", label: "Country (either side)", value: filters.country, any: "Any country", options: countryOptions },
          {
            name: "currency",
            label: "Currency",
            value: filters.currency,
            any: "Any currency",
            options: currencies.map((c) => ({ value: c, label: c })),
          },
          {
            name: "status",
            label: "Status",
            value: filters.status,
            any: "Active and inactive",
            options: [
              { value: "active", label: "Active" },
              { value: "inactive", label: "Inactive" },
            ],
          },
        ]}
      />

      {visible.length === 0 ? (
        <EmptyState
          title={corridors.length === 0 ? "No corridors yet" : "No corridors match these filters"}
          body={
            corridors.length === 0
              ? "Without an active corridor, buyers can't buy from sellers paid out in another country. Create one below."
              : "Clear the filters to see every corridor."
          }
        />
      ) : (
        <>
          <p className="text-sm text-muted">
            {visible.length} of {corridors.length} corridors
          </p>
          <ul className="space-y-4">
            {visible.map((c) => (
              <li key={c.id}>
                <CorridorCard corridor={c} />
              </li>
            ))}
          </ul>
        </>
      )}

      <Panel title="New corridor">
        <CorridorForm markets={marketOptions} countries={countryOptions} />
      </Panel>
    </>
  );
}

function CorridorCard({ corridor: c }: { corridor: Corridor }) {
  const state = corridorState(c);
  const meta = STATE_META[state];
  const warnings = corridorWarnings(c);
  return (
    <article className="space-y-3 rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">
            Buyers in {c.marketIso2} to sellers paid in {c.payeeIso2}
          </p>
          <p className="text-sm text-ink-soft">
            {c.transactionCurrency === c.settlementCurrency
              ? `${c.transactionCurrency} end to end, no conversion`
              : `${c.transactionCurrency} purchases settled in ${c.settlementCurrency}`}
          </p>
        </div>
        <Badge tone={meta.tone}>{meta.label}</Badge>
      </div>
      <p className="text-xs text-muted">
        {c.complianceApprovedAt
          ? `Approved ${formatDateTime(c.complianceApprovedAt)} · reference ${c.complianceReference ?? "—"}`
          : "Not approved yet"}
        {c.notes ? ` · ${c.notes}` : ""}
      </p>
      {warnings.length > 0 && (
        <Notice tone="warning">
          <ul className="list-disc space-y-1 pl-4">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}
      <div className="space-y-3 border-t border-line pt-3">
        {!c.complianceApprovedAt && state !== "needs-fx" && <ApproveCorridorForm id={c.id} />}
        {state !== "needs-fx" || c.isActive ? (
          <ActivationControl target={{ type: "corridor" }} id={c.id} isActive={c.isActive} impact={corridorImpact(c, !c.isActive)} />
        ) : null}
      </div>
    </article>
  );
}
