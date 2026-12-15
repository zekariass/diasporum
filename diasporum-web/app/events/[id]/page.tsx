import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { getPublicEvent, listRelatedEvents } from "@/lib/events/api";
import { attendeesLabel, dateTimeRange, headerDate, ticketLabel, whereLabel, zoneNote } from "@/lib/events/format";
import { buildEventJsonLd, eventAppLink, eventDescription, eventPath, jsonLdString } from "@/lib/events/seo";
import { appStoreLinks, siteUrl } from "@/lib/site";
import { EventsHeader } from "@/components/events/events-header";
import { EventCard } from "@/components/events/event-card";
import { EventCover } from "@/components/events/event-cover";
import { EventAppCta } from "@/components/events/app-cta";
import { ShareButton } from "@/components/events/share-button";
import { CalendarIcon, PinIcon, TicketIcon, VideoIcon } from "@/components/events/icons";
import { SiteFooter } from "@/components/site/site-footer";

export async function generateMetadata({ params }: PageProps<"/events/[id]">): Promise<Metadata> {
  const { id } = await params;
  const result = await getPublicEvent(id);
  if (result.status !== "ok") {
    return {
      title: result.status === "not-found" ? "Event not found" : "Event unavailable",
      robots: { index: false, follow: true },
    };
  }
  const event = result.data;
  const description = eventDescription(event);
  const path = eventPath(event.id);
  return {
    title: event.title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      title: event.title,
      description,
      url: path,
      ...(event.coverUrl ? { images: [{ url: event.coverUrl, alt: event.title }] } : {}),
    },
    twitter: {
      card: event.coverUrl ? "summary_large_image" : "summary",
      title: event.title,
      description,
      ...(event.coverUrl ? { images: [event.coverUrl] } : {}),
    },
  };
}

/** Renders nothing; tells Next.js the runtime metadata above is intentional. */
async function Connection() {
  await connection();
  return null;
}

export default function EventDetailPage(props: PageProps<"/events/[id]">) {
  return (
    <div className="bg-background">
      <EventsHeader />
      <Suspense fallback={<DetailFallback />}>
        <Detail params={props.params} />
      </Suspense>
      <Suspense fallback={null}>
        <Connection />
      </Suspense>
      <SiteFooter />
    </div>
  );
}

function DetailFallback() {
  return (
    <main className="mx-auto max-w-[1104px] px-4 pb-24 pt-8 sm:px-6" aria-busy="true">
      <div className="aspect-[21/9] w-full animate-pulse rounded-2xl bg-line" />
      <div className="mt-6 h-8 w-2/3 animate-pulse rounded bg-line" />
    </main>
  );
}

async function Detail({ params }: Pick<PageProps<"/events/[id]">, "params">) {
  const { id } = await params;
  const result = await getPublicEvent(id);
  if (result.status === "not-found") notFound();
  if (result.status === "unavailable") {
    return (
      <main className="mx-auto max-w-[640px] px-4 py-24 text-center sm:px-6">
        <h1 className="text-2xl font-extrabold text-ink">We can&apos;t load this event right now</h1>
        <p className="mt-3 text-ink-soft">Please try again in a few minutes.</p>
        <Link href="/events" className="mt-6 inline-block font-semibold text-brand-700 hover:underline">
          Back to events
        </Link>
      </main>
    );
  }

  const event = result.data;
  const online = event.eventMode === "ONLINE_EXTERNAL";
  const url = new URL(eventPath(event.id), siteUrl()).toString();
  const price = ticketLabel(event.tickets);
  const going = attendeesLabel(event.attending);
  const related = await listRelatedEvents(event);
  const storeLinks = appStoreLinks();

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(buildEventJsonLd(event, url)) }} />

      <main className="mx-auto max-w-[1104px] px-4 pb-28 pt-6 sm:px-6 lg:pb-16">
        <nav aria-label="Breadcrumb" className="mb-4 text-sm">
          <Link href="/events" className="font-semibold text-brand-700 hover:underline">
            ← All events
          </Link>
        </nav>

        <EventCover coverUrl={event.coverUrl} className="aspect-[21/9] w-full rounded-2xl" />

        <header className="mt-6">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-700">
            <time dateTime={event.startsAt}>{headerDate(event.startsAt, event.timezone)}</time>
          </p>
          <h1 className="mt-1 max-w-3xl text-3xl font-extrabold leading-tight tracking-tight text-ink md:text-4xl">{event.title}</h1>
          {event.organizerName && (
            <p className="mt-3 text-[15px] text-muted">
              Hosted by <span className="font-semibold text-ink-soft">{event.organizerName}</span>
            </p>
          )}
          <div className="mt-4">
            <ShareButton url={url} title={event.title} />
          </div>
        </header>

        <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_360px]">
          <div className="min-w-0">
            <section aria-labelledby="about-heading">
              <h2 id="about-heading" className="text-lg font-bold text-ink">
                About this event
              </h2>
              {event.description ? (
                <p className="mt-3 whitespace-pre-line break-words text-[15px] leading-relaxed text-ink-soft">{event.description}</p>
              ) : (
                <p className="mt-3 text-[15px] text-muted">The organiser has not added a description yet.</p>
              )}
            </section>

            {related.length > 0 && (
              <section aria-labelledby="related-heading" className="mt-12">
                <h2 id="related-heading" className="mb-4 text-lg font-bold text-ink">
                  More events like this
                </h2>
                <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                  {related.map((e) => (
                    <li key={e.id}>
                      <EventCard event={e} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start" aria-label="Event details">
            <div className="rounded-2xl border border-line bg-white p-5">
              <dl className="space-y-4 text-sm text-ink-soft">
                <div className="flex gap-3">
                  <dt className="mt-0.5 shrink-0 text-muted">
                    <CalendarIcon className="size-5" />
                    <span className="sr-only">When</span>
                  </dt>
                  <dd>
                    <time dateTime={event.startsAt}>{dateTimeRange(event.startsAt, event.endsAt, event.timezone)}</time>
                    <span className="mt-0.5 block text-[13px] text-muted">{zoneNote(event.timezone)}</span>
                  </dd>
                </div>
                <div className="flex gap-3">
                  <dt className="mt-0.5 shrink-0 text-muted">
                    {online ? <VideoIcon className="size-5" /> : <PinIcon className="size-5" />}
                    <span className="sr-only">Where</span>
                  </dt>
                  <dd>
                    {online ? "Online event" : whereLabel(event)}
                    {online && <span className="mt-0.5 block text-[13px] text-muted">The join link is shared with people who RSVP.</span>}
                  </dd>
                </div>
                {price && (
                  <div className="flex gap-3">
                    <dt className="mt-0.5 shrink-0 text-muted">
                      <TicketIcon className="size-5" />
                      <span className="sr-only">Tickets</span>
                    </dt>
                    <dd className="font-semibold text-ink">
                      {price}
                    </dd>
                  </div>
                )}
              </dl>
              {going && <p className="mt-4 border-t border-line pt-4 text-[13px] font-semibold text-ink-soft">{going}</p>}
            </div>

            <EventAppCta eventId={event.id} storeLinks={storeLinks} ticketed={!!event.tickets} />
          </aside>
        </div>
      </main>

      {/* Phone/tablet action bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-4 border-t border-line bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
        <span className="truncate text-sm font-bold text-ink">{price ?? "RSVP in the app"}</span>
        <a
          href={eventAppLink(event.id)}
          className="shrink-0 rounded-full bg-brand-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/30"
        >
          Open in the app
        </a>
      </div>
    </>
  );
}
