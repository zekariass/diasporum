import Link from "next/link";
import { publishEvent } from "@/app/business/[account]/events/actions";
import { signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { count, eventWhen, money, plural } from "@/lib/business/format";
import { eventStatus } from "@/lib/business/labels";
import { zoneName } from "@/lib/business/event-time";
import { accountPath, safeTimezone } from "@/lib/business/paths";
import type { Days } from "@/lib/business/series";
import { payoutNote, payoutRows, ticketMoney, ticketPrice } from "@/lib/business/tickets";
import type { EventDetail, TicketSales, TicketSummary } from "@/lib/business/types";
import { ActionForm } from "./action-form";
import { CountChart } from "./series-charts";
import { Card, Notice, RangeHeading, SECONDARY, Status } from "./ui";

/** One event: what it is, how it sells or who is coming, and the money. */
export async function EventPanel({ account, stored, days, href, now }: {
  account: string;
  stored: EventDetail;
  days: Days;
  href: (days: Days) => string;
  now: Date;
}) {
  const { event, counts } = stored;
  const viewer = await viewerTimezone();
  const [report, sales] = await signedIn(() => Promise.all([api.singleEventReport(event.id, { days, timezone: viewer }), api.ticketSales(event.id)]));
  const sold = sales.byType.reduce((sum, t) => sum + t.quantitySold, 0);
  const places = sales.byType.reduce((sum, t) => sum + t.quantityTotal, 0);
  const currency = sales.currencyCode;
  const withTickets = currency !== null && sales.byType.length > 0;
  const summary = withTickets && sales.byType.some((t) => t.priceAmount > 0 || t.grossRevenue > 0) ? await signedIn(() => api.ticketSummary(event.id)) : null;

  const requests = withTickets ? await signedIn(() => api.refundRequests(event.id)) : [];

  const timezone = safeTimezone(event.timezone);
  const page = (name: string) => accountPath(account, `events/${event.id}${name}`);
  const look = eventStatus({ ...event, onSale: stored.tickets !== null && !stored.soldOut, soldOut: withTickets && sold >= places }, now);

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-bold leading-6 text-ink">{event.title}</h2>
              <Status look={look} />
            </div>
            <p className="text-sm text-muted">
              {eventWhen(event.startsAt, event.endsAt, timezone, now)}
              {timezone === viewer ? "" : ` (${zoneName(timezone)} time)`}
              {event.eventMode === "ONLINE_EXTERNAL" ? ", online" : event.locationName ? `, ${event.locationName}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            {event.status === "DRAFT" && !event.cancelledAt && (
              <ActionForm action={publishEvent.bind(null, event.id)} label="Publish" busy="Publishing…" primary />
            )}
            {!event.cancelledAt && <Link href={page("")} className={SECONDARY}>Edit event</Link>}
            {(!event.cancelledAt || withTickets) && <Link href={page("/tickets")} className={SECONDARY}>Ticket types</Link>}
            {withTickets && sold + requests.length > 0 && <Link href={page("/refunds")} className={SECONDARY}>Orders and refunds</Link>}
            {withTickets && <Link href={page("/codes")} className={SECONDARY}>Promo codes</Link>}
            <Link href={page("/guests")} className={SECONDARY}>Guest list</Link>
          </div>
        </div>
      </Card>

      {event.cancelledAt && <Notice tone="red">This event is cancelled. Buyers of paid tickets get their money back automatically.</Notice>}

      {requests.length > 0 && (
        <Notice tone="amber">
          {plural(requests.length, "buyer")} asked for a refund.{" "}
          <Link href={page("/refunds")} className="font-semibold underline">Answer now</Link>
        </Notice>
      )}

      <RangeHeading title={withTickets ? "How it sells" : "Who is coming"} days={days} href={href} />
      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[3_1_340px]">
          {withTickets
            ? <CountChart heading="Tickets sold" series={report.tickets} days={days} one="ticket" />
            : <CountChart heading="People who said they're going" series={report.going} days={days} one="person" many="people" />}
        </div>
        {summary && currency ? (
          <Payout summary={summary} currency={currency} timezone={viewer} now={now} />
        ) : (
          <Card title="Answers so far" className="flex-[2_1_240px]">
            <Row label="Going" text={event.capacity === null ? count(counts.going) : `${count(counts.going)} of ${count(event.capacity)}`} />
            <Row label="Interested" text={count(counts.interested)} />
            {(event.capacity !== null || counts.waitlisted > 0) && <Row label="Waiting list" text={count(counts.waitlisted)} />}
          </Card>
        )}
      </div>

      {withTickets && <Tickets rows={sales.byType} currency={currency} sold={sold} places={places} />}
    </>
  );
}

function Row({ label, text, strong = false }: { label: string; text: string; strong?: boolean }) {
  return (
    <p className={`flex justify-between gap-3 py-2 text-sm ${strong ? "mt-1 border-t border-line pt-3 font-bold text-ink" : "text-ink-soft"}`}>
      <span>{label}</span>
      <span className="tabular-nums text-ink">{text}</span>
    </p>
  );
}

function Payout({ summary, currency, timezone, now }: { summary: TicketSummary; currency: string; timezone: string; now: Date }) {
  const { rows, total } = payoutRows(summary);
  const text = (amount: number) => `${amount < 0 ? "−" : ""}${money(ticketMoney(Math.abs(amount), currency))}`;
  return (
    <Card title="Your payout" className="flex-[2_1_240px]">
      {rows.map((r) => <Row key={r.label} label={r.label} text={text(r.amount)} />)}
      <Row label={total.label} text={text(total.amount)} strong />
      <p className="mt-2 text-[13px] leading-[18px] text-muted">{payoutNote(summary, currency, timezone, now)}</p>
    </Card>
  );
}

function Tickets({ rows, currency, sold, places }: { rows: TicketSales["byType"]; currency: string; sold: number; places: number }) {
  return (
    <Card title="Tickets" aside={<span className="text-[13px] text-muted">{count(sold)} of {plural(places, "ticket")} sold</span>} flush>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-[13px] text-muted">
            <th scope="col" className="py-3 pl-5 pr-2 font-medium">Ticket</th>
            <th scope="col" className="hidden px-2 py-3 text-right font-medium sm:table-cell">Price</th>
            <th scope="col" className="px-2 py-3 text-right font-medium">Sold</th>
            <th scope="col" className="py-3 pl-2 pr-5 text-right font-medium">Sales</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((t) => (
            <tr key={t.ticketTypeId}>
              <td className="py-3 pl-5 pr-2">
                <span className="font-semibold text-ink">{t.name}</span>
                {!t.active && <span className="text-muted">, not on sale</span>}
                {/* The column that doesn't fit on a phone. */}
                <span className="block text-[13px] text-ink-soft sm:hidden">{ticketPrice(t.priceAmount, currency)}</span>
              </td>
              <td className="hidden whitespace-nowrap px-2 py-3 text-right tabular-nums text-ink sm:table-cell">{ticketPrice(t.priceAmount, currency)}</td>
              <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums text-ink">{count(t.quantitySold)} of {count(t.quantityTotal)}</td>
              <td className="whitespace-nowrap py-3 pl-2 pr-5 text-right tabular-nums text-ink">{money(ticketMoney(t.grossRevenue, currency))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
