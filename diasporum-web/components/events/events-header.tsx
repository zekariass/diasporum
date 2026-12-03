import { SiteHeader } from "@/components/site/site-header";
import { PinIcon, SearchIcon } from "./icons";

const EVENTS_NAV = [
  { label: "Find events", href: "/events" },
  { label: "This weekend", href: "/events?date=weekend" },
  { label: "About Diasporum", href: "/" },
];

/** Site header with the events search pill (desktop) and search row (mobile). */
export function EventsHeader({
  query = "",
  location = "London",
}: {
  query?: string;
  location?: string;
}) {
  return (
    <SiteHeader
      nav={EVENTS_NAV}
      action={{ label: "Get the app", href: "/#download" }}
      search={
        <form
          action="/events"
          className="hidden h-11 flex-1 items-center rounded-full border border-[#a9a8b3] bg-white transition focus-within:border-brand-600 focus-within:ring-4 focus-within:ring-brand-600/15 md:flex"
        >
          <div className="flex flex-1 items-center gap-2 pl-5">
            <SearchIcon className="size-4 shrink-0 text-muted" />
            <input
              name="q"
              defaultValue={query}
              placeholder="Search events"
              aria-label="Search events"
              className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
            />
          </div>
          <div className="h-6 w-px bg-[#dbdae3]" />
          <div className="flex w-[220px] items-center gap-2 pl-4">
            <PinIcon className="size-4 shrink-0 text-muted" />
            <input
              name="location"
              defaultValue={location}
              placeholder="Choose a location"
              aria-label="Location"
              className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
            />
          </div>
          <button
            type="submit"
            aria-label="Search"
            className="m-1 grid size-9 shrink-0 place-items-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700"
          >
            <SearchIcon className="size-4" strokeWidth={2.5} />
          </button>
        </form>
      }
      mobileSearch={
        <form action="/events" className="flex h-10 items-center rounded-full border border-[#a9a8b3] bg-white">
          <div className="flex flex-1 items-center gap-2 pl-4">
            <SearchIcon className="size-4 shrink-0 text-muted" />
            <input
              name="q"
              defaultValue={query}
              placeholder="Search events"
              aria-label="Search events"
              className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
            />
          </div>
          <div className="h-5 w-px bg-[#dbdae3]" />
          <div className="flex w-[130px] items-center gap-2 pl-3">
            <PinIcon className="size-4 shrink-0 text-muted" />
            <input
              name="location"
              defaultValue={location}
              placeholder="Location"
              aria-label="Location"
              className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
            />
          </div>
          <button
            type="submit"
            aria-label="Search"
            className="m-1 grid size-8 shrink-0 place-items-center rounded-full bg-brand-600 text-white"
          >
            <SearchIcon className="size-3.5" strokeWidth={2.5} />
          </button>
        </form>
      }
    />
  );
}
