import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, Empty, PageBody, PageHeader, PageSkeleton, Pager, PillLink, PillRow, SearchForm, ShareBar } from "@/components/business/ui";
import { requireAccount, requireEvent, signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { count, plural, shortTime } from "@/lib/business/format";
import { GUEST_TABS, type GuestTab } from "@/lib/business/labels";
import { accountPath, param, parsePage } from "@/lib/business/paths";
import type { GuestPage, ParticipantPage } from "@/lib/business/types";

export const metadata: Metadata = { title: "Guest list" };

type Props = PageProps<"/business/[account]/events/[eventId]/guests">;

const PAGE_SIZE = 50;

export default function GuestsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Guests {...props} />
    </Suspense>
  );
}

async function Guests({ params, searchParams }: Props) {
  const { account: accountId, eventId } = await params;
  const account = await requireAccount(accountId);
  const { event, counts } = await requireEvent(account, eventId);
  const query = await searchParams;
  const q = param(query.q).trim().slice(0, 100);
  const page = parsePage(param(query.page));
  const asked = GUEST_TABS.find((t) => t.show === param(query.show))?.show;

  const all = await signedIn(() => api.ticketGuests(event.id, { page: 0, size: 1 }));
  const show: GuestTab = asked ?? (all.total > 0 ? "TICKETS" : "GOING");
  const number: Record<GuestTab, number> = { TICKETS: all.total, GOING: counts.going, INTERESTED: counts.interested, WAITLISTED: counts.waitlisted };
  const [guests, people, timezone] = await Promise.all([
    show === "TICKETS" ? signedIn(() => api.ticketGuests(event.id, { q: q || undefined, page, size: PAGE_SIZE })) : null,
    show === "TICKETS" ? null : signedIn(() => api.eventParticipants(event.id, { status: show, page, size: PAGE_SIZE })),
    viewerTimezone(),
  ]);
  const href = (change: Record<string, string | number | null>) => accountPath(account.id, `events/${event.id}/guests`, { show, ...change });

  return (
    <>
      <PageHeader title="Guest list" description={event.title} back={{ href: accountPath(account.id, "events", { event: event.id }), label: "Back to the event" }} />
      <PageBody>
        {all.tickets > 0 && (
          <Card>
            <p className="mb-2 flex flex-wrap justify-between gap-x-3 text-sm">
              <span className="font-semibold text-ink">{count(all.checkedIn)} of {plural(all.tickets, "ticket")} checked in</span>
              <span className="text-muted">Tickets are scanned in the app</span>
            </p>
            <ShareBar part={all.checkedIn} whole={all.tickets} />
          </Card>
        )}
        <div className="flex flex-wrap justify-between gap-3">
          <PillRow label="Which guests">
            {GUEST_TABS.map((t) => (
              <PillLink key={t.show} href={href({ show: t.show })} active={t.show === show}>{t.label} {count(number[t.show])}</PillLink>
            ))}
          </PillRow>
          {show === "TICKETS" && all.total > 0 && (
            <SearchForm action={accountPath(account.id, `events/${event.id}/guests`)} label="Name or order number" q={q} keep={{ show }} />
          )}
        </div>
        <Card flush>
          {guests ? <TicketHolders guests={guests} q={q} clear={href({})} timezone={timezone} /> : people && show !== "TICKETS" && <People people={people} title={number[show] > 0 ? "No more people" : NOBODY[show]} />}
        </Card>
        <Pager label="Guest pages" page={page} size={PAGE_SIZE} total={guests?.total ?? number[show]} href={(p) => href({ q: q || null, page: p || null })} />
      </PageBody>
    </>
  );
}

/** One line per order and kind of ticket. */
function TicketHolders({ guests, q, clear, timezone }: { guests: GuestPage; q: string; clear: string; timezone: string }) {
  if (guests.items.length === 0) {
    return q ? (
      <Empty title="Nobody matches">
        <Link href={clear} className="font-semibold text-brand-700 hover:underline">Show all ticket holders</Link>
      </Empty>
    ) : <Empty title={guests.total > 0 ? "No more ticket holders" : "No tickets sold yet"}>Everyone with a valid ticket is listed here.</Empty>;
  }
  const now = new Date();
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-line text-left text-[13px] text-muted">
          <th scope="col" className="py-3 pl-5 pr-2 font-medium">Name</th>
          <th scope="col" className="hidden px-2 py-3 font-medium sm:table-cell">Ticket</th>
          <th scope="col" className="hidden px-2 py-3 font-medium lg:table-cell">Order</th>
          <th scope="col" className="hidden px-2 py-3 font-medium lg:table-cell">Bought</th>
          <th scope="col" className="py-3 pl-2 pr-5 text-right font-medium">Checked in</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {guests.items.map((g, i) => {
          const ticket = `${count(g.tickets)} × ${g.ticketTypeName}`;
          return (
            <tr key={`${g.orderId}-${i}`}>
              <td className="py-3 pl-5 pr-2">
                <span className="font-semibold text-ink">{g.name ?? "No name given"}</span>
                {/* The columns that don't fit on a phone. */}
                <span className="block text-[13px] text-ink-soft sm:hidden">{ticket}</span>
                <span className="block text-[13px] text-muted lg:hidden">{g.orderNumber}</span>
              </td>
              <td className="hidden px-2 py-3 text-ink sm:table-cell">{ticket}</td>
              <td className="hidden whitespace-nowrap px-2 py-3 text-ink-soft lg:table-cell">{g.orderNumber}</td>
              <td className="hidden whitespace-nowrap px-2 py-3 text-ink-soft lg:table-cell">{shortTime(g.boughtAt, timezone, now)}</td>
              <td className={`whitespace-nowrap py-3 pl-2 pr-5 text-right tabular-nums ${g.checkedIn > 0 ? "font-semibold text-emerald-800" : "text-muted"}`}>
                {count(g.checkedIn)} of {count(g.tickets)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const NOBODY: Record<Exclude<GuestTab, "TICKETS">, string> = {
  GOING: "Nobody has said they're going yet",
  INTERESTED: "Nobody has said they're interested yet",
  WAITLISTED: "Nobody is waiting for a place",
};

function People({ people, title }: { people: ParticipantPage; title: string }) {
  if (people.items.length === 0) return <Empty title={title} />;
  return (
    <ul className="divide-y divide-line">
      {people.items.map(({ profile }) => (
        <li key={profile.id} className="px-5 py-3 text-sm">
          <span className="font-semibold text-ink">{profile.displayName ?? profile.username ?? "No name given"}</span>
          {profile.displayName && profile.username && <span className="ml-2 text-muted">@{profile.username}</span>}
        </li>
      ))}
    </ul>
  );
}
