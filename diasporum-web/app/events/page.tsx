import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { listPublicEvents } from "@/lib/events/api";
import {
  isRefinedView,
  parseDiscoveryParams,
  type DiscoveryParams,
} from "@/lib/events/discovery";
import { appStoreLinks } from "@/lib/site";
import { EventsHeader } from "@/components/events/events-header";
import { EventsFilters } from "@/components/events/events-filters";
import { EventsPagination } from "@/components/events/pagination";
import { EventCard } from "@/components/events/event-card";
import { AppPromo } from "@/components/events/app-promo";
import { SiteFooter } from "@/components/site/site-footer";

const TITLE = "Community events";
const DESCRIPTION =
  "Public diaspora community events on Diasporum: cultural nights, networking, workshops, family days and more. RSVP and get tickets in the app.";

export async function generateMetadata({ searchParams }: PageProps<"/events">): Promise<Metadata> {
  const params = parseDiscoveryParams(await searchParams);
  const result = await listPublicEvents(params);
  const hasEvents = result.status === "ok" && result.data.items.length > 0;
  return {
    title: TITLE,
    description: DESCRIPTION,
    // Every filtered or paged view points at the plain list; empty or unreachable lists stay out of search.
    alternates: { canonical: "/events" },
    robots: !hasEvents ? { index: false, follow: true } : isRefinedView(params) ? { index: false, follow: true } : undefined,
    openGraph: { type: "website", title: TITLE, description: DESCRIPTION, url: "/events" },
  };
}

/** Renders nothing; tells Next.js the runtime metadata above is intentional. */
async function Connection() {
  await connection();
  return null;
}

export default function EventsPage(props: PageProps<"/events">) {
  return (
    <div className="bg-background">
      <Suspense fallback={<BrowseFallback />}>
        <Browse searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <Connection />
      </Suspense>
    </div>
  );
}

function BrowseFallback() {
  return (
    <>
      <EventsHeader />
      <main className="mx-auto max-w-[1272px] px-4 pb-16 pt-8 sm:px-6" aria-busy="true">
        <div className="h-9 w-64 animate-pulse rounded bg-line" />
        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="animate-pulse overflow-hidden rounded-2xl border border-line bg-white">
              <div className="aspect-[16/9] bg-line" />
              <div className="space-y-2 p-4">
                <div className="h-3 w-24 rounded bg-line" />
                <div className="h-4 w-full rounded bg-line" />
                <div className="h-3 w-32 rounded bg-line" />
              </div>
            </div>
          ))}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

function StateCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-white px-6 py-16 text-center">
      <h2 className="text-xl font-bold text-ink">{title}</h2>
      <div className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">{children}</div>
    </div>
  );
}

async function Browse({ searchParams }: Pick<PageProps<"/events">, "searchParams">) {
  const params: DiscoveryParams = parseDiscoveryParams(await searchParams);
  const result = await listPublicEvents(params);
  const filtered = isRefinedView(params);
  const storeLinks = appStoreLinks();

  return (
    <>
      <EventsHeader query={params.q ?? ""} />
      <main className="mx-auto max-w-[1272px] px-4 pb-16 pt-8 sm:px-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">{TITLE}</h1>
        <p className="mt-2 max-w-2xl text-ink-soft">
          Events that organisers have made public. Open one to see the details, then RSVP or get tickets in the app.
        </p>

        <div className="mt-6">
          <EventsFilters params={params} />
        </div>

        <div className="mt-8" aria-live="polite">
          {result.status === "unavailable" ? (
            <StateCard title="We can't load events right now">
              <p>Something went wrong on our side. Please try again in a few minutes. Your events are safe in the app.</p>
            </StateCard>
          ) : result.data.items.length === 0 && !result.data.nextCursor ? (
            filtered ? (
              <StateCard title="No events match these filters">
                <p>Try a different search, country or date range.</p>
                <Link href="/events" className="mt-4 inline-block font-semibold text-brand-700 hover:underline">
                  Clear filters
                </Link>
              </StateCard>
            ) : (
              <StateCard title="Public events are coming soon">
                <p>
                  There are no public events to show yet. Community events are shared inside the Diasporum app, and public
                  ones will appear here as organisers publish them.
                </p>
                <Link href="/#download" className="mt-4 inline-block font-semibold text-brand-700 hover:underline">
                  Get the app
                </Link>
              </StateCard>
            )
          ) : (
            <>
              <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {result.data.items.map((event) => (
                  <li key={event.id}>
                    <EventCard event={event} />
                  </li>
                ))}
              </ul>
              <EventsPagination params={params} data={result.data} />
            </>
          )}
        </div>

        <AppPromo storeLinks={storeLinks} />
      </main>
      <SiteFooter />
    </>
  );
}
