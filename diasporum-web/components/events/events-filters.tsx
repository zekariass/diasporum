import Link from "next/link";
import { EVENT_CATEGORIES, categoryLabel, countryName, countryOptions, eventsHref, hasActiveFilters, type DiscoveryParams } from "@/lib/events/discovery";
import { SearchIcon, XIcon } from "./icons";

const FIELD =
  "w-full rounded-xl border border-[#a9a8b3] bg-white px-3.5 py-2.5 text-sm text-ink outline-none transition placeholder:text-muted focus:border-brand-600 focus:ring-4 focus:ring-brand-600/15";
const LABEL = "mb-1.5 block text-[13px] font-semibold text-ink-soft";

/**
 * Plain GET form: filters live in the URL, work without JavaScript and can be shared. Changing a
 * filter always starts again from page 1 (the form never submits `page`/`cursor`).
 */
export function EventsFilters({ params }: { params: DiscoveryParams }) {
  const countries = countryOptions();
  const knownCategory = !params.category || EVENT_CATEGORIES.some((c) => c.key === params.category);

  const chips: { key: string; label: string; href: string }[] = [];
  if (params.q) chips.push({ key: "q", label: `“${params.q}”`, href: eventsHref(params, { q: null }) });
  if (params.category) chips.push({ key: "category", label: categoryLabel(params.category), href: eventsHref(params, { category: null }) });
  if (params.country) chips.push({ key: "country", label: countryName(params.country), href: eventsHref(params, { country: null }) });
  if (params.from) chips.push({ key: "from", label: `From ${params.from}`, href: eventsHref(params, { from: null }) });
  if (params.to) chips.push({ key: "to", label: `Until ${params.to}`, href: eventsHref(params, { to: null }) });

  return (
    <section aria-labelledby="filters-heading" className="rounded-2xl border border-line bg-white p-4 sm:p-5">
      <h2 id="filters-heading" className="sr-only">
        Search and filter events
      </h2>
      <form action="/events" method="get" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[2fr_1.2fr_1.2fr_1fr_1fr_auto] lg:items-end">
        <div className="sm:col-span-2 lg:col-span-1">
          <label htmlFor="f-q" className={LABEL}>
            Search
          </label>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input id="f-q" name="q" type="search" defaultValue={params.q ?? ""} maxLength={100} placeholder="Event, place or organiser" className={`${FIELD} pl-10`} />
          </div>
        </div>
        <div>
          <label htmlFor="f-category" className={LABEL}>
            Category
          </label>
          <select id="f-category" name="category" defaultValue={params.category ?? ""} className={FIELD}>
            <option value="">All categories</option>
            {!knownCategory && params.category && <option value={params.category}>{categoryLabel(params.category)}</option>}
            {EVENT_CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-country" className={LABEL}>
            Country
          </label>
          <select id="f-country" name="country" defaultValue={params.country ?? ""} className={FIELD}>
            <option value="">All countries</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-from" className={LABEL}>
            From
          </label>
          <input id="f-from" name="from" type="date" defaultValue={params.from ?? ""} className={FIELD} />
        </div>
        <div>
          <label htmlFor="f-to" className={LABEL}>
            Until
          </label>
          <input id="f-to" name="to" type="date" defaultValue={params.to ?? ""} className={FIELD} />
        </div>
        <button
          type="submit"
          className="rounded-full bg-brand-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/30 sm:col-span-2 lg:col-span-1"
        >
          Show events
        </button>
      </form>

      {hasActiveFilters(params) && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <span className="text-[13px] font-semibold text-muted">Filtering by</span>
          {chips.map((chip) => (
            <Link
              key={chip.key}
              href={chip.href}
              aria-label={`Remove filter ${chip.label}`}
              className="group inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1.5 text-[13px] font-semibold text-brand-700 transition hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/30"
            >
              {chip.label}
              <XIcon className="size-3.5 opacity-60 transition group-hover:opacity-100" />
            </Link>
          ))}
          <Link href="/events" className="text-[13px] font-semibold text-muted hover:text-ink hover:underline">
            Clear all
          </Link>
        </div>
      )}
    </section>
  );
}
