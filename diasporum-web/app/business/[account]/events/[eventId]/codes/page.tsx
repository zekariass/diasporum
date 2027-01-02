import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { changeCode, deleteCode } from "./actions";
import { Bars } from "@/components/business/bars";
import { CodeBoard, type CodeExtras } from "@/components/business/code-board";
import { CodeButtons } from "@/components/business/code-buttons";
import { RemoveButton } from "@/components/business/remove-button";
import { CountChart, MoneyChart } from "@/components/business/series-charts";
import { Card, Empty, Notice, PRIMARY, PageBody, PageHeader, PageSkeleton, RangeHeading, SECONDARY } from "@/components/business/ui";
import { requireAccount, requireEvent, signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { codeOfEvent, codeTab, times, usableText, worksFor, type Code } from "@/lib/business/codes";
import { money } from "@/lib/business/format";
import { accountPath, param, safeTimezone } from "@/lib/business/paths";
import { parseDays } from "@/lib/business/series";

export const metadata: Metadata = { title: "Promo codes" };

type Props = PageProps<"/business/[account]/events/[eventId]/codes">;

export default function PromoCodesPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PromoCodes {...props} />
    </Suspense>
  );
}

async function PromoCodes({ params, searchParams }: Props) {
  const { account: accountId, eventId } = await params;
  const account = await requireAccount(accountId);
  const { event } = await requireEvent(account, eventId);
  const query = await searchParams;
  const days = parseDays(param(query.days));
  const viewer = await viewerTimezone();
  const [settings, types, stored, report] = await signedIn(() => Promise.all([
    api.ticketSettings(event.id), api.ticketTypes(event.id), api.promoCodes(event.id), api.promoCodeReport(event.id, { days, timezone: viewer }),
  ]));

  const now = new Date();
  const timezone = safeTimezone(event.timezone);
  const closed = event.cancelledAt !== null || new Date(event.endsAt ?? event.startsAt) < now;
  const sells = settings.ticketed && settings.currencyCode !== null && types.length > 0;
  const codes = stored.map(codeOfEvent).reverse();
  const used = report.codes.filter((c) => c.orders > 0);

  const base = `events/${event.id}/codes`;
  const keep = { days: query.days ? days : null };
  const href = (change: Record<string, string | number | null | undefined>) => accountPath(account.id, base, { ...keep, ...change });
  const amount = (amountMinor: number) => (report.currencyCode ? money({ amountMinor, currencyCode: report.currencyCode, exponent: report.exponent }) : null);

  const extras = (c: Code): CodeExtras => {
    const source = stored.find((p) => p.id === c.id)!;
    const totals = report.codes.find((r) => r.id === c.id);
    const tab = codeTab(c, now, closed);
    return {
      buttons: (
        <CodeButtons
          code={c.code}
          here={href({ open: c.id })}
          // A used-up or ended code can get more uses or a later end.
          editHref={closed ? null : accountPath(account.id, `${base}/${c.id}`)}
          turn={tab === "ENDED" ? null : { on: tab === "PAUSED", action: changeCode.bind(null, event.id, c.id, tab === "PAUSED" ? "on" : "pause") }}
        />
      ),
      sold: amount(totals?.sold ?? 0),
      moneyOff: amount(totals?.moneyOff ?? 0),
      scope: { label: "Works for", text: worksFor(source.applicableTicketTypeIds, types) },
      remove: c.used === 0 && !totals ? (
        <RemoveButton
          label="Delete code"
          busyLabel="Deleting…"
          question={`Delete ${c.code}?`}
          detail="Nobody has used it yet, so it goes away completely."
          action={deleteCode.bind(null, event.id, c.id)}
          next={href({ show: tab })}
        />
      ) : null,
    };
  };

  return (
    <>
      <PageHeader
        title="Promo codes"
        description={usableText(sells ? codes.filter((c) => codeTab(c, now, closed) === "ACTIVE").length : 0)}
        back={{ href: accountPath(account.id, "events", { event: event.id }), label: event.title }}
      >
        {sells && !closed && <Link href={accountPath(account.id, `${base}/new`)} className={PRIMARY}>New code</Link>}
      </PageHeader>
      <PageBody>
        {closed
          ? <Notice>This event is {event.cancelledAt ? "cancelled" : "over"}, so nobody can use its codes any more.</Notice>
          : !sells && codes.length > 0 && <Notice tone="amber">Ticket sales are off, so nobody can use these codes.</Notice>}
        {codes.length === 0 ? (
          <Card flush>
            {sells || closed
              ? <Empty title="No promo codes yet">{!closed && "Make a code, share it with the people you invite, and see here how many tickets it sells."}</Empty>
              : (
                <Empty title="Sell tickets first">
                  <p>A promo code takes something off the price of a ticket.</p>
                  <Link href={accountPath(account.id, `events/${event.id}/tickets`)} className={`mt-4 ${SECONDARY}`}>Ticket types</Link>
                </Empty>
              )}
          </Card>
        ) : (
          <>
            {/* On phones the codes come first, and how they are doing after them. */}
            <div className={`order-last flex-col gap-5 lg:order-none ${param(query.open) ? "hidden lg:flex" : "flex"}`}>
              <RangeHeading title="How codes are doing" days={days} href={(d) => href({ days: d, show: param(query.show), open: param(query.open) })} />
              <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
                <CountChart heading="Tickets sold with a code" series={report.tickets} days={days} one="ticket" />
                {report.currencyCode && (
                  <MoneyChart heading="Money off" series={report.moneyOff} currencyCode={report.currencyCode} exponent={report.exponent} days={days} />
                )}
                <Card title="Which codes people use">
                  {used.length === 0
                    ? <p className="text-sm text-muted">Nobody used a code in this time.</p>
                    : <Bars rows={used.slice(0, 6).map((c) => ({ key: c.id, label: c.code, text: times(c.orders), value: c.orders }))} />}
                </Card>
              </div>
            </div>
            <CodeBoard
              codes={codes} show={param(query.show)} open={param(query.open)} closed={closed} href={href} timezone={timezone} now={now} extras={extras}
            />
          </>
        )}
      </PageBody>
    </>
  );
}
