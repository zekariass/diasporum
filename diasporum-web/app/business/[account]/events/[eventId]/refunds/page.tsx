import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DecideRefund, RefundTickets } from "@/components/business/refund-forms";
import { CountChart, MoneyChart } from "@/components/business/series-charts";
import { Card, Empty, Notice, PageBody, PageHeader, PageSkeleton, Pager, RangeHeading, SearchForm } from "@/components/business/ui";
import { managesEventMoney, requireAccount, requireEvent, signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { money, plural, shortTime } from "@/lib/business/format";
import { accountPath, param, parsePage } from "@/lib/business/paths";
import { ticketNames } from "@/lib/business/refunds";
import { parseDays } from "@/lib/business/series";
import { ticketMoney, ticketPrice } from "@/lib/business/tickets";

export const metadata: Metadata = { title: "Orders and refunds" };

type Props = PageProps<"/business/[account]/events/[eventId]/refunds">;

const PAGE_SIZE = 20;

export default function RefundsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Refunds {...props} />
    </Suspense>
  );
}

async function Refunds({ params, searchParams }: Props) {
  const { account: accountId, eventId } = await params;
  const account = await requireAccount(accountId);
  const { event } = await requireEvent(account, eventId);
  const query = await searchParams;
  const days = parseDays(param(query.days));
  const q = param(query.q).trim().slice(0, 100);
  const page = parsePage(param(query.page));
  const timezone = await viewerTimezone();
  const [report, requests, orders] = await signedIn(() => Promise.all([
    api.ticketRefundReport(event.id, { days, timezone }),
    api.refundRequests(event.id),
    api.ticketOrders(event.id, { q: q || undefined, page, size: PAGE_SIZE }),
  ]));
  const mayRefund = managesEventMoney(account);
  const now = new Date();
  const base = `events/${event.id}/refunds`;
  const keep = { days: query.days ? days : null, q: q || null };
  const href = (change: Record<string, string | number | null>) => accountPath(account.id, base, { ...keep, ...change });

  return (
    <>
      <PageHeader
        title="Orders and refunds"
        description={event.title}
        back={{ href: accountPath(account.id, "events", { event: event.id }), label: "Back to the event" }}
      />
      <PageBody>
        {!mayRefund && <Notice>Only an owner or administrator can give money back. You can see how things stand.</Notice>}
        {requests.length > 0 && (
          <Card title="Buyers who want their money back" flush>
            <ul className="divide-y divide-line">
              {requests.map((r) => {
                const amount = money(ticketMoney(r.amount, r.currencyCode));
                return (
                  <li key={r.refundIds[0]} className="flex flex-col gap-3 px-5 py-4">
                    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">{r.buyerName ?? "No name given"}</p>
                        <p className="text-[13px] leading-[18px] text-muted">{ticketNames(r.ticketTypeNames)}. Order {r.orderNumber}. Asked {shortTime(r.requestedAt, timezone, now)}.</p>
                      </div>
                      <span className="text-sm font-semibold tabular-nums text-ink">{amount}</span>
                    </div>
                    <p className="whitespace-pre-line text-sm leading-[22px] text-ink-soft [overflow-wrap:anywhere]">{r.reason}</p>
                    {mayRefund && <DecideRefund eventId={event.id} refundIds={r.refundIds} amount={amount} />}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}

        <RangeHeading title="Refunds over time" days={days} href={(d) => href({ days: d })} />
        <div className="grid gap-5 xl:grid-cols-2">
          {report.currencyCode && (
            <MoneyChart heading="Money given back" series={report.amount} currencyCode={report.currencyCode} exponent={report.exponent} days={days} />
          )}
          <CountChart heading="Tickets refunded" series={report.tickets} days={days} one="ticket" />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-ink">Orders</h2>
          {(orders.total > 0 || q) && (
            <SearchForm action={accountPath(account.id, base)} label="Name or order number" q={q} keep={{ days: keep.days ? String(keep.days) : undefined }} />
          )}
        </div>
        <Card flush>
          {orders.items.length === 0 ? (
            q || page > 0 ? (
              <Empty title={q ? "Nobody matches" : "No more orders"}>
                <Link href={accountPath(account.id, base, { days: keep.days })} className="font-semibold text-brand-700 hover:underline">Show all orders</Link>
              </Empty>
            ) : <Empty title="No tickets sold yet">Every order shows up here once it is paid.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {orders.items.map((o) => (
                <li key={o.id}>
                  <details className="group" open={q !== "" && orders.items.length === 1}>
                    <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-4 px-5 py-3 text-sm hover:bg-background">
                      <span className="min-w-0">
                        <span className="block font-semibold text-ink">{o.buyerName ?? "No name given"}</span>
                        <span className="block text-[13px] leading-[18px] text-muted">{o.orderNumber}, {plural(o.tickets.length, "ticket")}, {shortTime(o.boughtAt, timezone, now)}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2 font-semibold tabular-nums text-ink">
                        {ticketPrice(o.totalAmount, o.currencyCode)}
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-[18px] text-muted transition group-open:rotate-180" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                      </span>
                    </summary>
                    <div className="px-5 pb-5 pt-1"><RefundTickets eventId={event.id} order={o} mayRefund={mayRefund} /></div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Pager label="Order pages" page={page} size={PAGE_SIZE} total={orders.total} href={(p) => href({ page: p || null })} />
      </PageBody>
    </>
  );
}
