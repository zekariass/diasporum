import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { CategoryActiveToggle, CategoryEditor, CategoryForm } from "@/components/console/category-forms";
import { FilterBar } from "@/components/console/filter-bar";
import { ApiProblem, Badge, EmptyState, Mono, Notice, PageHeader, Panel, SkeletonRows } from "@/components/console/ui";
import { humanize } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import { getCountryCategories, listActiveCountries } from "@/lib/taxonomy/api";
import type { CategoryAdminView } from "@/lib/taxonomy/types";

export const metadata: Metadata = { title: "Taxonomy" };

const MODULE_LABELS: Record<string, string> = { FEED: "Feed", EVENT: "Events", COMMUNITY_HELP: "Community help" };

export default function TaxonomyPage({ searchParams }: PageProps<"/admin-console/taxonomy">) {
  return (
    <>
      <PageHeader
        title="Taxonomy"
        description="Practical categories of each destination country: what members in that country can tag feed posts, events and community-help requests with. Every community living in the country shares its categories."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Categories searchParams={searchParams} />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Categories({ searchParams }: Pick<PageProps<"/admin-console/taxonomy">, "searchParams">) {
  const sp = await searchParams;
  const countriesResult = await adminLoad(listActiveCountries);
  if (!countriesResult.ok) return <ApiProblem error={countriesResult.error} />;
  const countries = [...countriesResult.data].sort((a, b) => a.name.localeCompare(b.name));
  const base = consolePath("/taxonomy");
  if (countries.length === 0) {
    return <EmptyState title="No active countries" body="Categories belong to a destination country; activate countries first." />;
  }

  const country = countries.find((c) => c.id === sp.country) ?? null;
  const filter = (
    <FilterBar
      action={base}
      clearHref={base}
      fields={[
        {
          name: "country",
          label: "Destination country",
          value: country?.id,
          any: "Choose a country",
          options: countries.map((c) => ({ value: c.id, label: `${c.name} (${c.iso2})` })),
        },
      ]}
    />
  );
  if (!country) {
    return (
      <>
        {filter}
        <EmptyState title="Choose a country" body="Categories are configured per destination country." />
      </>
    );
  }

  const result = await adminLoad(() => getCountryCategories(country.id));
  return (
    <>
      {filter}
      {!result.ok ? (
        <ApiProblem error={result.error} />
      ) : (
        <CategoryList categories={result.data} countryId={country.id} countryName={country.name} />
      )}
      <Panel title={`New category in ${country.name}`}>
        <CategoryForm countryId={country.id} />
      </Panel>
    </>
  );
}

function CategoryList({ categories, countryId, countryName }: { categories: CategoryAdminView[]; countryId: string; countryName: string }) {
  if (categories.length === 0) {
    return <EmptyState title={`No categories in ${countryName} yet`} body="Members there can't pick a category until one is created below." />;
  }
  const active = categories.filter((c) => c.active).length;
  return (
    <>
      <Notice tone="info">
        {active} of {categories.length} categories are switched on, listed in the apps&apos; order (sort order, then name). A
        category code is permanent once set; the apps and filters match on it and on the slug.
      </Notice>
      <ul className="space-y-3">
        {categories.map((c) => (
          <li key={c.id}>
            <article className={`space-y-3 rounded-2xl border border-line p-5 ${c.active ? "bg-white" : "bg-slate-50/60"}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-ink">{c.name}</p>
                  <p className="text-sm text-ink-soft">
                    <Mono>{c.slug}</Mono>
                    {c.categoryCode && (
                      <>
                        {" "}
                        · <Mono>{c.categoryCode}</Mono>
                      </>
                    )}{" "}
                    · {humanize(c.colorToken)}
                    {c.iconKey ? ` · icon ${c.iconKey}` : ""} · sort {c.sortOrder}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {c.modules.map((m) => (
                    <Badge key={m} tone="info">
                      {MODULE_LABELS[m] ?? humanize(m)}
                    </Badge>
                  ))}
                  <Badge tone={c.active ? "success" : "neutral"}>{c.active ? "On" : "Off"}</Badge>
                </div>
              </div>
              {c.description && <p className="text-sm text-ink-soft">{c.description}</p>}
              <div className="flex flex-wrap items-start gap-3 border-t border-line pt-3">
                <CategoryEditor countryId={countryId} category={c} />
                <CategoryActiveToggle id={c.id} name={c.name} active={c.active} />
              </div>
            </article>
          </li>
        ))}
      </ul>
    </>
  );
}
