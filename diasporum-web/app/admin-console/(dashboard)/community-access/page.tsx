import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { CommunityActiveToggle, CountryChangeWaiverForm, ModuleSwitch } from "@/components/console/community-access-forms";
import { FilterBar } from "@/components/console/filter-bar";
import { ApiProblem, Badge, EmptyState, Mono, Notice, PageHeader, Panel, SkeletonRows } from "@/components/console/ui";
import { humanize } from "@/lib/ads/format";
import { getModuleFlags } from "@/lib/community-access/api";
import { resolveModules, stateText, switchImpact, type ScopeFlags } from "@/lib/community-access/resolve";
import { COMMUNITY_MODULES, EXTENDED_MODULES, type AccessScope } from "@/lib/community-access/types";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import { getCommunity, listActiveCountries, searchCommunities } from "@/lib/taxonomy/api";
import type { CommunityView, CountryView } from "@/lib/taxonomy/types";

export const metadata: Metadata = { title: "Community access" };

type Tab = "global" | "country" | "community" | "support";

const TABS: { tab: Tab; label: string }[] = [
  { tab: "global", label: "Everywhere" },
  { tab: "country", label: "By country" },
  { tab: "community", label: "By community" },
  { tab: "support", label: "Member support" },
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEARCH_SIZE = 50;

type SearchParams = PageProps<"/admin-console/community-access">["searchParams"];

function one(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export default function CommunityAccessPage({ searchParams }: PageProps<"/admin-console/community-access">) {
  return (
    <>
      <PageHeader
        title="Community access"
        description="Which community modules members get. A module can be switched off everywhere, in one destination country, or in one community; the most specific setting wins, and a module with no setting is on. Every change is audited."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Access searchParams={searchParams} />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Access({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab: Tab = TABS.find((t) => t.tab === sp.tab)?.tab ?? "global";
  const base = consolePath("/community-access");

  return (
    <>
      <nav aria-label="Scope" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.tab}
            href={t.tab === "global" ? base : `${base}?tab=${t.tab}`}
            aria-current={t.tab === tab ? "page" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${t.tab === tab ? "bg-ink text-white" : "bg-white text-ink-soft ring-1 ring-inset ring-line hover:bg-brand-50"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {tab === "global" && <GlobalScope />}
      {tab === "country" && <CountryScope base={base} countryId={one(sp.country)} />}
      {tab === "community" && (
        <CommunityScope base={base} communityId={one(sp.community)} search={one(sp.q)} destinationId={one(sp.dest)} />
      )}
      {tab === "support" && (
        <Panel title="Waive a country-change wait">
          <p className="mb-4 text-sm text-muted">
            Members can change their origin or current country only so often. When one picked the wrong countries, waive the wait
            so they can move again straight away. You need the member&apos;s user ID.
          </p>
          <CountryChangeWaiverForm />
        </Panel>
      )}
    </>
  );
}

/* -------------------------------------------------------------- module table */

function ModuleTable({ scope, flags, where }: { scope: AccessScope; flags: ScopeFlags; where: string }) {
  const states = resolveModules(scope, COMMUNITY_MODULES, flags);
  const countryId = scope.kind === "country" ? scope.countryId : null;
  const communityId = scope.kind === "community" ? scope.communityId : null;
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white">
      <div className="border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold text-ink">Modules in {where}</h2>
        <p className="mt-0.5 text-xs text-muted">
          &ldquo;On&rdquo; or &ldquo;Off&rdquo; stores a setting for exactly this scope. A setting can&apos;t be removed once stored: set it to
          match the broader one instead.
        </p>
      </div>
      <ul className="divide-y divide-line">
        {states.map((s) => (
          <li key={s.moduleKey} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="min-w-48">
              <p className="text-sm font-semibold text-ink">{humanize(s.moduleKey)}</p>
              <p className="text-xs text-muted">
                {EXTENDED_MODULES.includes(s.moduleKey) ? "Default and extended communities" : "Default communities only"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={s.enabled ? "success" : "danger"}>{stateText(s)}</Badge>
              {s.own === null && <span className="text-xs text-muted">not set here</span>}
            </div>
            <ModuleSwitch
              moduleKey={s.moduleKey}
              countryId={countryId}
              communityId={communityId}
              own={s.own}
              onImpact={switchImpact(scope, true, where)}
              offImpact={switchImpact(scope, false, where)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

async function GlobalScope() {
  const result = await adminLoad(() => getModuleFlags());
  if (!result.ok) return <ApiProblem error={result.error} />;
  return <ModuleTable scope={{ kind: "global" }} flags={{ global: result.data }} where="every community" />;
}

function countryLabel(c: CountryView): string {
  return `${c.name} (${c.iso2})`;
}

async function CountryScope({ base, countryId }: { base: string; countryId: string | undefined }) {
  const countriesResult = await adminLoad(listActiveCountries);
  if (!countriesResult.ok) return <ApiProblem error={countriesResult.error} />;
  const countries = [...countriesResult.data].sort((a, b) => a.name.localeCompare(b.name));
  const country = countries.find((c) => c.id === countryId) ?? null;

  const filter = (
    <FilterBar
      action={base}
      clearHref={`${base}?tab=country`}
      hidden={{ tab: "country" }}
      fields={[
        {
          name: "country",
          label: "Destination country",
          value: country?.id,
          any: "Choose a country",
          options: countries.map((c) => ({ value: c.id, label: countryLabel(c) })),
        },
      ]}
    />
  );
  if (!country) {
    return (
      <>
        {filter}
        <EmptyState title="Choose a country" body="A country setting applies to every community living in that country." />
      </>
    );
  }

  const result = await adminLoad(() => Promise.all([getModuleFlags({ countryId: country.id }), getModuleFlags()]));
  return (
    <>
      {filter}
      {!result.ok ? (
        <ApiProblem error={result.error} />
      ) : (
        <ModuleTable
          scope={{ kind: "country", countryId: country.id }}
          flags={{ country: result.data[0], global: result.data[1] }}
          where={`communities living in ${country.name}`}
        />
      )}
    </>
  );
}

async function CommunityScope({
  base,
  communityId,
  search,
  destinationId,
}: {
  base: string;
  communityId: string | undefined;
  search: string | undefined;
  destinationId: string | undefined;
}) {
  const countriesResult = await adminLoad(listActiveCountries);
  if (!countriesResult.ok) return <ApiProblem error={countriesResult.error} />;
  const countries = [...countriesResult.data].sort((a, b) => a.name.localeCompare(b.name));
  const names = new Map(countries.map((c) => [c.id, c.name]));
  const destination = countries.find((c) => c.id === destinationId)?.id ?? null;
  const q = (search ?? "").trim().slice(0, 100);

  return (
    <>
      <form action={base} method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-white p-4">
        <input type="hidden" name="tab" value="community" />
        <label className="block min-w-56 flex-1">
          <span className="text-xs font-medium text-ink-soft">Community name or slug</span>
          <input
            name="q"
            defaultValue={q}
            maxLength={100}
            className="mt-1 block w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Living in</span>
          <select
            name="dest"
            defaultValue={destination ?? ""}
            className="mt-1 block max-w-56 rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
          >
            <option value="">Any country</option>
            {countries.map((c) => (
              <option key={c.id} value={c.id}>
                {countryLabel(c)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90">
          Search
        </button>
      </form>

      {communityId && UUID_RE.test(communityId) ? (
        <SelectedCommunity communityId={communityId} names={names} />
      ) : (
        <CommunityResults base={base} search={q} destination={destination} names={names} />
      )}
    </>
  );
}

function communityLine(c: CommunityView, names: Map<string, string>): string {
  return `From ${names.get(c.originCountryId) ?? "another country"}, living in ${names.get(c.destinationCountryId) ?? "another country"}`;
}

async function CommunityResults({
  base,
  search,
  destination,
  names,
}: {
  base: string;
  search: string;
  destination: string | null;
  names: Map<string, string>;
}) {
  if (search === "" && destination === null) {
    return <EmptyState title="Find a community" body="Search by name or slug, or list the communities living in one country." />;
  }
  const result = await adminLoad(() => searchCommunities({ search, destinationCountryId: destination, size: SEARCH_SIZE }));
  if (!result.ok) return <ApiProblem error={result.error} />;
  const { items, total } = result.data;
  if (items.length === 0) return <EmptyState title="No communities match" body="Try part of the name, or another country." />;

  const hrefFor = (id: string) => {
    const params = new URLSearchParams({ tab: "community", community: id });
    if (search) params.set("q", search);
    if (destination) params.set("dest", destination);
    return `${base}?${params.toString()}`;
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <p className="text-sm font-semibold text-ink">
          {total} {total === 1 ? "community" : "communities"}
        </p>
        {total > items.length && <p className="text-xs text-muted">Showing the first {items.length}; narrow the search to see others.</p>}
      </div>
      <ul className="divide-y divide-line">
        {items.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">{c.name}</p>
              <p className="text-xs text-muted">{communityLine(c, names)}</p>
            </div>
            <div className="flex flex-wrap items-start gap-3">
              <Badge tone={c.active ? "success" : "neutral"}>{c.active ? "Active" : "Inactive"}</Badge>
              <Link href={hrefFor(c.id)} className="py-1 text-sm font-semibold text-brand-700 hover:underline">
                Modules →
              </Link>
              <CommunityActiveToggle communityId={c.id} name={c.name} active={c.active} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function SelectedCommunity({ communityId, names }: { communityId: string; names: Map<string, string> }) {
  const result = await adminLoad(async () => {
    const community = await getCommunity(communityId);
    const [own, country, global] = await Promise.all([
      getModuleFlags({ communityId }),
      getModuleFlags({ countryId: community.destinationCountryId }),
      getModuleFlags(),
    ]);
    return { community, flags: { community: own, country, global } };
  });
  if (!result.ok) return <ApiProblem error={result.error} notFoundLabel="This community" />;
  const { community: c, flags } = result.data;

  return (
    <>
      <Panel title={c.name} aside={<Badge tone={c.active ? "success" : "neutral"}>{c.active ? "Active" : "Inactive"}</Badge>}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 text-sm text-ink-soft">
            <p>{communityLine(c, names)}</p>
            <p className="text-xs text-muted">
              <Mono>{c.slug}</Mono> · community <Mono>{c.id}</Mono>
            </p>
          </div>
          <CommunityActiveToggle communityId={c.id} name={c.name} active={c.active} />
        </div>
      </Panel>
      {!c.active && <Notice tone="warning">This community is inactive: its module settings only matter once it is activated.</Notice>}
      <ModuleTable
        scope={{ kind: "community", communityId: c.id, destinationCountryId: c.destinationCountryId }}
        flags={flags}
        where={c.name}
      />
    </>
  );
}
