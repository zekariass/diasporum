import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EventPanel } from "@/components/business/event-panel";
import { NotYourRole } from "@/components/business/no-shop";
import { ShowFromTop } from "@/components/business/show-from-top";
import { Card, DateTile, Empty, Notice, PRIMARY, PageBody, PageHeader, PageSkeleton, Pager, Status } from "@/components/business/ui";
import { managesEvents, requireAccount, requireEvent, signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { count, plural } from "@/lib/business/format";
import { eventStatus } from "@/lib/business/labels";
import { accountPath, isUuid, param, parsePage, safeTimezone } from "@/lib/business/paths";
import { parseDays } from "@/lib/business/series";
import type { ManagedEvent } from "@/lib/business/types";

export const metadata: Metadata = { title: "Events" };

type Props = PageProps<"/business/[account]/events">;

const PAGE_SIZE = 20;

export default function EventsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Events {...props} />
    </Suspense>
  );
}

async function Events({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  if (!managesEvents(account)) return <NotYourRole title="Events" what="events" />;
  const query = await searchParams;
  const days = parseDays(param(query.days));
  const page = parsePage(param(query.page));
  const chosen = isUuid(param(query.event)) ? param(query.event) : null;

  const [list, asked] = await Promise.all([
    signedIn(() => api.managedEvents(account.businessAccountId, { page, size: PAGE_SIZE })),
    chosen ? requireEvent(account, chosen) : null,
  ]);
  // Without a choice, wide screens show the first event next to the list; small ones only the list.
  const first = list.items[0];
  const open = asked ?? (first ? await requireEvent(account, first.id) : null);
  const openId = open?.event.id;
  const now = new Date();

  const keep = { days: query.days ? days : null, page: page || null };
  const href = (change: Record<string, string | number | null>) => accountPath(account.id, "events", { ...keep, ...change });
  const create = accountPath(account.id, "events/new");

  return (
    <>
      <PageHeader title="Events" description={list.upcoming > 0 ? plural(list.upcoming, "upcoming event") : "No upcoming events"}>
        <Link href={create} className={PRIMARY}>Create event</Link>
      </PageHeader>
      <PageBody>
        {list.items.length === 0 && !open ? (
          <Card flush>
            {page > 0 ? (
              <Empty title="No more events">
                <Link href={href({ page: null })} className="font-semibold text-brand-700 hover:underline">Show the first ones</Link>
              </Empty>
            ) : (
              <Empty title="No events yet">Create one, set up tickets if you sell them, and see here who is coming.</Empty>
            )}
          </Card>
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className={`min-w-0 flex-col gap-3 ${chosen ? "hidden lg:flex" : "flex"}`}>
              <Card flush>
                <ul aria-label="Events" className="divide-y divide-line">
                  {list.items.map((e) => (
                    <EventRow
                      key={e.id}
                      event={e}
                      href={href({ event: e.id })}
                      open={chosen === e.id ? "chosen" : openId === e.id ? "default" : "no"}
                      now={now}
                    />
                  ))}
                  {list.items.length === 0 && <li><Empty title="No more events" /></li>}
                </ul>
              </Card>
              <Pager label="Event pages" page={page} size={PAGE_SIZE} total={list.total} href={(p) => href({ page: p || null })} />
            </div>
            {open && (
              <div className={`min-w-0 flex-col gap-5 ${chosen ? "flex" : "hidden lg:flex"}`}>
                {chosen && <ShowFromTop key={chosen} />}
                <Link href={href({})} className="self-start text-sm font-semibold text-brand-700 hover:underline lg:hidden">Back to all events</Link>
                {chosen && <Saved saved={param(query.saved)} status={open.event.status} />}
                <EventPanel key={openId} account={account.id} stored={open} days={days} href={(d) => href({ event: chosen, days: d })} now={now} />
              </div>
            )}
          </div>
        )}
      </PageBody>
    </>
  );
}

/** What the last save did, from the address it opened (see saveEvent). */
function Saved({ saved, status }: { saved: string; status: string }) {
  if (saved === "unpublished" && status === "DRAFT") {
    return <Notice tone="amber" role="status">Saved, but it couldn&apos;t be published. Check that the start is still ahead, then publish it again.</Notice>;
  }
  if (saved === "published" && status === "PUBLISHED") return <Notice tone="green" role="status">Saved. The event is published.</Notice>;
  if (saved !== "yes") return null;
  return <Notice tone="green" role="status">Saved.{status === "DRAFT" ? " Publish it when it is ready." : ""}</Notice>;
}

/** "default": shown next to the list because it is the first one, which only happens on wide screens. */
function EventRow({ event: e, href, open, now }: { event: ManagedEvent; href: string; open: "chosen" | "default" | "no"; now: Date }) {
  const look = open === "chosen" ? "bg-brand-50" : open === "default" ? "hover:bg-background lg:bg-brand-50" : "hover:bg-background";
  const soldOut = e.ticketTypes > 0 && e.ticketsSold >= e.ticketsTotal;
  const tickets = e.ticketTypes > 0 && (e.ticketed || e.ticketsSold > 0);
  return (
    <li>
      <Link href={href} scroll={false} aria-current={open === "chosen" ? "true" : undefined} className={`flex items-start gap-3.5 px-5 py-4 ${look}`}>
        <DateTile startsAt={e.startsAt} timezone={safeTimezone(e.timezone)} plain />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm font-semibold leading-5 text-ink">{e.title}</span>
          <span className="text-[13px] leading-[18px] text-ink-soft">
            {tickets
              ? `${count(e.ticketsSold)} of ${count(e.ticketsTotal)} tickets sold`
              : e.ticketed || e.status === "DRAFT" ? "Tickets not set up" : `${count(e.attending)} going`}
          </span>
          <span className="pt-1"><Status look={eventStatus({ ...e, soldOut: e.ticketed && soldOut }, now)} /></span>
        </span>
      </Link>
    </li>
  );
}
