import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActivationControl } from "@/components/console/activation-control";
import { AdminOnly } from "@/components/console/admin-only";
import { FilterBar } from "@/components/console/filter-bar";
import { RouteForm, type Option } from "@/components/console/route-form";
import { ApiProblem, Badge, EmptyState, Notice, PageHeader, Panel, SkeletonRows } from "@/components/console/ui";
import { formatDateTime, humanize, type Tone } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import {
  countryLabel,
  destinationLabel,
  filterRoutes,
  limitsText,
  parseRouteFilters,
  routeImpact,
  routeState,
  routeWarnings,
  type AccountInfo,
  type CountryLabels,
  type RouteState,
} from "@/lib/payment-routes/describe";
import { getCollectionRoutes, getPayoutRoutes } from "@/lib/payment-routes/api";
import { DESTINATION_TYPES, type CollectionRoute, type PayoutRoute, type RouteKind } from "@/lib/payment-routes/types";
import { getMarkets, getProviderAccounts } from "@/lib/shop-finance/api";
import { readCurrencyArray } from "@/lib/shop-finance/validate";
import { listActiveCountries } from "@/lib/taxonomy/api";

export const metadata: Metadata = { title: "Payment routes" };

const STATE_META: Record<RouteState, { label: string; tone: Tone }> = {
  live: { label: "Active", tone: "success" },
  inactive: { label: "Inactive", tone: "neutral" },
  scheduled: { label: "Scheduled", tone: "info" },
  expired: { label: "Expired", tone: "warning" },
};

const KIND_TABS: { kind: RouteKind; label: string }[] = [
  { kind: "collection", label: "Buyer payments" },
  { kind: "payout", label: "Seller payouts" },
];

export default function PaymentRoutesPage({ searchParams }: PageProps<"/admin-console/payment-routes">) {
  return (
    <>
      <PageHeader
        title="Payment routes"
        description="Where buyer money is collected and how sellers are paid. A buyer route says which provider account charges buyers of a market for a currency and payment method. A payout route says which provider account pays sellers of a country, and to what kind of destination."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Routes searchParams={searchParams} />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Routes({ searchParams }: Pick<PageProps<"/admin-console/payment-routes">, "searchParams">) {
  const sp = await searchParams;
  const kind: RouteKind = sp.kind === "payout" ? "payout" : "collection";
  const filters = parseRouteFilters(sp);

  const result = await adminLoad(() =>
    Promise.all([
      kind === "collection" ? getCollectionRoutes() : getPayoutRoutes(),
      getProviderAccounts(),
      listActiveCountries(),
      getMarkets(),
    ]),
  );
  if (!result.ok) return <ApiProblem error={result.error} />;
  const [routes, providerAccounts, countryList, markets] = result.data;

  const countries: CountryLabels = new Map(countryList.map((c) => [c.id, `${c.name} (${c.iso2})`]));
  const accounts = new Map<string, AccountInfo>(
    providerAccounts.map((a) => [
      a.id,
      { id: a.id, status: a.status, settlementCurrencies: readCurrencyArray(a.settlementCurrencies) },
    ]),
  );
  const countryOptions: Option[] = countryList.map((c) => ({ value: c.id, label: `${c.name} (${c.iso2})` }));
  const marketOptions: Option[] = markets.map((m) => ({ value: m.countryId, label: `${m.countryName} (${m.iso2})` }));
  const accountOptions: Option[] = providerAccounts.map((a) => ({
    value: a.id,
    label: `${humanize(a.providerKey)} · ${a.accountLabel} · ${a.merchantCountryIso2}${a.status === "ACTIVE" ? "" : ` (${humanize(a.status).toLowerCase()})`}`,
  }));

  const typed = routes as (CollectionRoute | PayoutRoute)[];
  const visible = filterRoutes(kind, typed, filters);
  const unique = (xs: string[]) => [...new Set(xs)].sort();
  const methods = kind === "collection" ? unique((routes as CollectionRoute[]).map((r) => r.paymentMethod)) : [...DESTINATION_TYPES];
  const base = consolePath("/payment-routes");
  const now = new Date();

  return (
    <>
      <nav aria-label="Route type" className="flex flex-wrap gap-2">
        {KIND_TABS.map((t) => (
          <Link
            key={t.kind}
            href={t.kind === "collection" ? base : `${base}?kind=${t.kind}`}
            aria-current={t.kind === kind ? "page" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${t.kind === kind ? "bg-ink text-white" : "bg-white text-ink-soft ring-1 ring-inset ring-line hover:bg-brand-50"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      <Notice tone="info">
        Routes are created inactive and can&apos;t be edited. Activating one is checked by the database: the provider account
        must be active, its capability for this country, currency and method must be verified and enabled
        {kind === "collection" ? ", and the account must settle the route's currency without conversion" : ""}. To change a
        route&apos;s priority or limits, create a new route and deactivate the old one.
      </Notice>

      <FilterBar
        action={base}
        clearHref={kind === "collection" ? base : `${base}?kind=${kind}`}
        hidden={kind === "collection" ? undefined : { kind }}
        fields={[
          {
            name: "country",
            label: kind === "collection" ? "Market or buyer country" : "Seller payout country",
            value: filters.country,
            any: "Any country",
            options: countryOptions,
          },
          {
            name: "currency",
            label: "Currency",
            value: filters.currency,
            any: "Any currency",
            options: unique(routes.map((r) => r.currencyCode)).map((c) => ({ value: c, label: c })),
          },
          {
            name: "provider",
            label: "Provider",
            value: filters.provider,
            any: "Any provider",
            options: unique(routes.map((r) => r.providerKey)).map((p) => ({ value: p, label: humanize(p) })),
          },
          {
            name: "method",
            label: kind === "collection" ? "Payment method" : "Paid to",
            value: filters.method,
            any: "Any",
            options: methods.map((m) => ({ value: m, label: humanize(m) })),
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
          title={routes.length === 0 ? "No routes yet" : "No routes match these filters"}
          body={
            routes.length === 0
              ? "Without an active route, buyers can't pay (or sellers can't be paid) in that market. Create one below."
              : "Clear the filters to see every route."
          }
        />
      ) : (
        <>
          <p className="text-sm text-muted">
            {visible.length} of {routes.length} routes
          </p>
          <ul className="space-y-4">
            {visible.map((r) => (
              <li key={r.id}>
                <RouteCard kind={kind} route={r} countries={countries} account={accounts.get(r.providerAccountId)} now={now} />
              </li>
            ))}
          </ul>
        </>
      )}

      <Panel title={kind === "collection" ? "New buyer payment route" : "New seller payout route"}>
        <RouteForm kind={kind} markets={marketOptions} countries={countryOptions} accounts={accountOptions} />
      </Panel>
    </>
  );
}

function RouteCard({
  kind,
  route: r,
  countries,
  account,
  now,
}: {
  kind: RouteKind;
  route: CollectionRoute | PayoutRoute;
  countries: CountryLabels;
  account: AccountInfo | undefined;
  now: Date;
}) {
  const state = routeState(r, now);
  const meta = STATE_META[state];
  const warnings = routeWarnings(kind, r, account, now);
  const title =
    kind === "collection"
      ? `${humanize((r as CollectionRoute).paymentMethod)} in ${r.currencyCode}`
      : `Pay sellers in ${r.currencyCode} to ${destinationLabel((r as PayoutRoute).destinationType)}`;
  const where =
    kind === "collection"
      ? `Market ${countryLabel(countries, (r as CollectionRoute).marketCountryId)} · buyers in ${
          (r as CollectionRoute).buyerCountryId ? countryLabel(countries, (r as CollectionRoute).buyerCountryId) : "any country"
        }`
      : `Sellers paid out in ${countryLabel(countries, (r as PayoutRoute).payeeCountryId)}`;

  return (
    <article className="space-y-3 rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">{title}</p>
          <p className="text-sm text-ink-soft">{where}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={meta.tone}>{meta.label}</Badge>
          <Badge>Priority {r.priority}</Badge>
        </div>
      </div>
      <p className="text-sm text-ink-soft">
        {humanize(r.providerKey)} account &ldquo;{r.accountLabel}&rdquo; · {limitsText(r)}
      </p>
      <p className="text-xs text-muted">
        From {formatDateTime(r.effectiveFrom)}
        {r.effectiveUntil ? ` until ${formatDateTime(r.effectiveUntil)}` : ""}
        {r.suspendedReason ? ` · switched off: ${r.suspendedReason}` : ""}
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
      <div className="border-t border-line pt-3">
        <ActivationControl
          target={{ type: "route", kind }}
          id={r.id}
          isActive={r.isActive}
          impact={routeImpact(kind, r, countries, !r.isActive)}
        />
      </div>
    </article>
  );
}
