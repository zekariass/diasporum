import { SiteHeader } from "@/components/site/site-header";
import { SearchIcon } from "./icons";

const EVENTS_NAV = [
  { label: "Find events", href: "/events" },
  { label: "About Diasporum", href: "/" },
];

function SearchForm({ query, compact }: { query: string; compact?: boolean }) {
  return (
    <form
      action="/events"
      role="search"
      className={
        compact
          ? "flex h-10 items-center rounded-full border border-[#a9a8b3] bg-white focus-within:border-brand-600 focus-within:ring-4 focus-within:ring-brand-600/15"
          : "hidden h-11 max-w-xl flex-1 items-center rounded-full border border-[#a9a8b3] bg-white transition focus-within:border-brand-600 focus-within:ring-4 focus-within:ring-brand-600/15 md:flex"
      }
    >
      <div className="flex flex-1 items-center gap-2 pl-4">
        <SearchIcon className="size-4 shrink-0 text-muted" />
        <input
          name="q"
          type="search"
          defaultValue={query}
          maxLength={100}
          placeholder="Search events"
          aria-label="Search events"
          className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
        />
      </div>
      <button
        type="submit"
        aria-label="Search"
        className={`m-1 grid shrink-0 place-items-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700 ${compact ? "size-8" : "size-9"}`}
      >
        <SearchIcon className="size-4" strokeWidth={2.5} />
      </button>
    </form>
  );
}

/** Site header with the events search pill (desktop) and search row (mobile). */
export function EventsHeader({ query = "" }: { query?: string }) {
  return (
    <SiteHeader
      nav={EVENTS_NAV}
      action={{ label: "Get the app", href: "/#download" }}
      search={<SearchForm query={query} />}
      mobileSearch={<SearchForm query={query} compact />}
    />
  );
}
