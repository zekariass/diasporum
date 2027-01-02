import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NotYourRole } from "@/components/business/no-shop";
import { AskForPayout } from "@/components/business/payout-form";
import { MoneyChart } from "@/components/business/series-charts";
import { Card, Empty, Notice, PageBody, PageHeader, PageSkeleton, Pager, RangeHeading, SECONDARY, ShopPicker, Status } from "@/components/business/ui";
import { can, managesEventMoney, pickShop, requireAccount, signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { money, plural, shortDate } from "@/lib/business/format";
import { accountLabel, breakdownLines, eventPayoutStatus, payoutDetail, payoutTitle, shopPayoutStatus } from "@/lib/business/money";
import { accountPath, param, parsePage } from "@/lib/business/paths";
import { shopAccountNote, shopAccountStatus } from "@/lib/business/payout-accounts";
import { parseDays, type Days } from "@/lib/business/series";
import { payoutNote, ticketMoney } from "@/lib/business/tickets";
import type { CurrencySeries, EventMoney, EventPayoutAccount, Money, ShopEarnings, ShopPayout, ShopPayoutSettings } from "@/lib/business/types";

export const metadata: Metadata = { title: "Money" };

type Props = PageProps<"/business/[account]/money">;

const PAGE_SIZE = 10;

export default function MoneyPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <MoneyOverview {...props} />
    </Suspense>
  );
}

async function MoneyOverview({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  const query = await searchParams;
  const shops = account.shops.filter((s) => can(s, "FINANCE"));
  const shop = pickShop({ ...account, shops }, param(query.shop));
  const seesEvents = managesEventMoney(account);
  if (!shop && !seesEvents) return <NotYourRole title="Money" what="money" />;

  const days = parseDays(param(query.days));
  const page = parsePage(param(query.page));
  const timezone = await viewerTimezone();
  const period = { days, timezone };
  const business = account.businessAccountId;
  const [fromShop, fromEvents] = await signedIn(() => Promise.all([
    shop && Promise.all([api.shopMoneyReport(shop.id, period), api.shopEarnings(shop.id), api.shopPayoutSettings(shop.id)]),
    seesEvents ? Promise.all([api.eventMoneyReport(business, period), api.eventMoney(business, { page, size: PAGE_SIZE }), api.eventPayoutAccounts(business)]) : null,
  ]));
  const now = new Date();
  const keep = { shop: shops.length > 1 && shop ? shop.id : null, days: query.days ? days : null };
  const href = (change: Record<string, string | number | null>) => accountPath(account.id, "money", { ...keep, ...change });
  const events = fromEvents && fromEvents[1].total > 0 ? fromEvents : null;

  return (
    <>
      <PageHeader title="Money" description="What you earn after fees and refunds, and what is paid out to you">
        {shop && <ShopPicker shops={shops} current={shop.id} href={(id) => accountPath(account.id, "money", { days: keep.days, shop: id })} />}
        <Link href={accountPath(account.id, "money/accounts", { shop: keep.shop })} className={SECONDARY}>Payout accounts</Link>
      </PageHeader>
      <PageBody>
        {!shop && !events ? (
          <Card flush><Empty title="No money yet">What you earn with a shop or with event tickets shows up here.</Empty></Card>
        ) : (
          <RangeHeading title="Earned and paid out" days={days} href={(d) => href({ days: d, page: page || null })} />
        )}
        {shop && fromShop && (
          <>
            <Graphs earned={fromShop[0].earned} paidOut={fromShop[0].paidOut} from="the shop" paidFrom={account.shops.length > 1 ? "all your shops" : undefined} days={days} none="No shop sales in this time." />
            <ShopMoney earnings={fromShop[1]} settings={fromShop[2]} several={account.shops.length > 1} account={account.id} shop={keep.shop} timezone={timezone} now={now} />
          </>
        )}
        {events && (
          <>
            <Graphs
              earned={events[0].currencies.map((c) => ({ ...c, sales: c.earned }))}
              paidOut={events[0].currencies.map((c) => ({ ...c, sales: c.paidOut }))}
              from="tickets"
              days={days}
              none="No ticket sales in this time."
            />
            <Card title="Your events" flush>
              {events[1].items.length === 0
                ? <Empty title="No more events" />
                : (
                  <ul className="divide-y divide-line">
                    {events[1].items.map((e) => <EventRow key={e.eventId} item={e} accounts={events[2]} account={account.id} timezone={timezone} now={now} />)}
                  </ul>
                )}
            </Card>
            <Pager label="Event pages" page={page} size={PAGE_SIZE} total={events[1].total} href={(p) => href({ page: p || null })} />
          </>
        )}
      </PageBody>
    </>
  );
}

/** One graph of what came in and one of what went out, for every currency. */
function Graphs({ earned, paidOut, from, paidFrom = from, days, none }: {
  earned: CurrencySeries[];
  paidOut: CurrencySeries[];
  from: string;
  /** Where the paid out money comes from, when that is more than `from`. */
  paidFrom?: string;
  days: Days;
  none: string;
}) {
  const codes = [...new Set([...earned, ...paidOut].map((s) => s.currencyCode))];
  if (codes.length === 0) return <p className="text-sm text-muted">{none}</p>;
  const suffix = (code: string) => (codes.length > 1 ? ` in ${code}` : "");
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      {codes.flatMap((code) => [
        { key: `in-${code}`, heading: `Earned from ${from}${suffix(code)}`, series: earned.find((s) => s.currencyCode === code) },
        { key: `out-${code}`, heading: `Paid out from ${paidFrom}${suffix(code)}`, series: paidOut.find((s) => s.currencyCode === code) },
      ]).map(({ key, heading, series }) => series && (
        <MoneyChart key={key} heading={heading} series={series.sales} currencyCode={series.currencyCode} exponent={series.exponent} days={days} />
      ))}
    </div>
  );
}

function Figure({ label, amount, note }: { label: string; amount: Money; note: string }) {
  return (
    <div className="min-w-0 flex-[1_1_180px]">
      <dt className="text-[13px] leading-[18px] text-muted">{label}</dt>
      <dd className={`mt-1 text-xl font-bold tabular-nums ${amount.amountMinor < 0 ? "text-rose-700" : "text-ink"}`}>{signed(amount)}</dd>
      <dd className="mt-1 text-[13px] leading-[18px] text-ink-soft">{note}</dd>
    </div>
  );
}

const signed = (amount: Money) => `${amount.amountMinor < 0 ? "−" : ""}${money({ ...amount, amountMinor: Math.abs(amount.amountMinor) })}`;

function ShopMoney({ earnings, settings, several, account, shop, timezone, now }: {
  earnings: ShopEarnings;
  settings: ShopPayoutSettings;
  several: boolean;
  account: string;
  shop: string | null;
  timezone: string;
  now: Date;
}) {
  return (
    <>
      <Card title="Your shop's money now">
        {earnings.balances.length === 0 ? (
          <p className="text-sm leading-[22px] text-ink-soft">Nothing yet. Once buyers pay for orders, you see here what you get and when.</p>
        ) : (
          <div className="flex flex-col gap-6">
            {earnings.balances.map((b) => (
              <dl key={b.currencyCode} className="flex flex-wrap gap-x-6 gap-y-5">
                <Figure label="On hold" amount={b.pending} note={settings.holdDays > 0 ? `Comes free ${plural(settings.holdDays, "day")} after delivery` : "Comes free after delivery"} />
                <Figure label="Ready to pay out" amount={b.available} note={b.available.amountMinor < 0 ? "You owe this after a refund. It comes off your next payouts" : "Sent to you automatically"} />
                <Figure label="On its way" amount={b.reserved} note="Being sent right now" />
                <Figure label="Paid out so far" amount={b.paidOut} note="Since you opened" />
              </dl>
            ))}
            {several && <p className="text-[13px] leading-[18px] text-muted">If you run more shops as the same seller, this is the money of all of them together.</p>}
          </div>
        )}
      </Card>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Payouts from the shop" flush>
          {earnings.payoutHistory.length === 0 ? (
            <Empty title="No payouts yet">Every payout is listed here with what was taken off.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {earnings.payoutHistory.map((p) => (
                <PayoutRow key={p.id} payout={p} order={p.sellerOrderId && accountPath(account, "orders", { shop, order: p.sellerOrderId })} timezone={timezone} now={now} />
              ))}
            </ul>
          )}
        </Card>
        <Card title="Where the money goes" aside={<Link href={accountPath(account, "money/accounts", { shop })} className="text-sm font-semibold text-brand-700 hover:underline">Payout accounts</Link>}>
          {settings.accounts.length === 0 ? (
            <Notice tone="amber">No payout account yet, so nothing can be paid out. Add one under Payout accounts.</Notice>
          ) : (
            <ul className="flex flex-col gap-4">
              {settings.accounts.map((a) => (
                <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{a.displayLabel || a.providerDisplayName}</p>
                    <p className="text-[13px] leading-[18px] text-muted">{[a.currencyCode, a.isDefault ? "used first" : ""].filter(Boolean).join(", ")}</p>
                    {!a.eligibleForPayout && <p className="mt-1 text-[13px] leading-[18px] text-ink-soft">{shopAccountNote(a)}</p>}
                  </div>
                  <Status look={shopAccountStatus(a)} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

function PayoutRow({ payout: p, order, timezone, now }: { payout: ShopPayout; order: string | null; timezone: string; now: Date }) {
  const detail = payoutDetail(p);
  const lines = breakdownLines(p);
  const top = (
    <>
      <span className="min-w-0">
        <span className="block font-semibold text-ink">{payoutTitle(p)}</span>
        <span className="block text-[13px] leading-[18px] text-muted">
          {p.paidAt ? `Paid ${shortDate(p.paidAt, timezone, now)}` : shortDate(p.createdAt, timezone, now)}
          {p.destinationLabel ? `, ${p.destinationLabel}` : ""}
        </span>
      </span>
      <span className="flex flex-col items-end gap-1.5">
        <span className="font-semibold tabular-nums text-ink">{money(p.amount)}</span>
        <Status look={shopPayoutStatus(p.status)} />
      </span>
    </>
  );
  const row = "flex justify-between gap-4 px-5 py-3.5 text-sm";
  return (
    <li>
      {lines.length === 0 && !order ? <div className={row}>{top}</div> : (
        <details>
          <summary className={`cursor-pointer list-none hover:bg-background ${row}`}>{top}</summary>
          <div className="px-5 pb-4">
            <dl className="rounded-[10px] bg-background px-3.5 py-2.5">
              {lines.map((l) => (
                <div key={l.label} className="flex justify-between gap-4 py-1 text-sm text-ink-soft">
                  <dt>{l.label}</dt>
                  <dd className="tabular-nums text-ink">{l.less ? "−" : ""}{money(l.amount)}</dd>
                </div>
              ))}
            </dl>
            {order && <Link href={order} className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:underline">Open the order</Link>}
          </div>
        </details>
      )}
      {detail && <p className="px-5 pb-3.5 text-[13px] leading-[18px] text-ink-soft">{detail}</p>}
    </li>
  );
}

function EventRow({ item: e, accounts, account, timezone, now }: {
  item: EventMoney;
  accounts: EventPayoutAccount[];
  account: string;
  timezone: string;
  now: Date;
}) {
  const amount = (n: number) => signed(ticketMoney(n, e.currencyCode));
  const usable = accounts
    .filter((a) => a.verificationStatus !== "REJECTED" && (a.currencyCode === null || a.currencyCode === e.currencyCode))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  return (
    <li className="flex flex-col gap-3 px-5 py-4 text-sm">
      <div className="flex justify-between gap-4">
        <div className="min-w-0">
          <Link href={accountPath(account, "events", { event: e.eventId })} className="font-semibold text-ink hover:underline">{e.title}</Link>
          <p className="text-[13px] leading-[18px] text-muted">{shortDate(e.startsAt, timezone, now)}</p>
        </div>
        <p className="text-right">
          <span className="block font-semibold tabular-nums text-ink">{amount(e.payout.ledgerBalance)}</span>
          <span className="block text-[13px] leading-[18px] text-muted">left to pay out</span>
        </p>
      </div>
      {e.payouts.length > 0 && (
        <ul aria-label={`Payouts for ${e.title}`} className="flex flex-col gap-2 rounded-[10px] bg-background px-3.5 py-2.5">
          {e.payouts.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <span className="text-ink-soft">
                {p.completedAt ? `Paid ${shortDate(p.completedAt, timezone, now)}` : `Asked ${shortDate(p.createdAt, timezone, now)}`}
                {p.failureReason ? `. ${p.failureReason}` : ""}
              </span>
              <span className="flex items-center gap-3"><Status look={eventPayoutStatus(p)} /><span className="tabular-nums text-ink">{amount(p.netPayoutAmount)}</span></span>
            </li>
          ))}
        </ul>
      )}
      {e.payout.eligible ? (
        usable.length > 0
          ? <AskForPayout key={e.payout.availableBalance} eventId={e.eventId} amount={amount(e.payout.availableBalance)} accounts={usable.map((a) => ({ id: a.id, label: accountLabel(a) }))} />
          : (
            <Notice tone="amber">
              {amount(e.payout.availableBalance)} is ready.{" "}
              <Link href={accountPath(account, "money/accounts/new", { for: "tickets", currency: e.currencyCode })} className="font-semibold underline">Add a payout account for {e.currencyCode}</Link>, then ask for it here.
            </Notice>
          )
      ) : <p className="text-[13px] leading-[18px] text-ink-soft">{payoutNote(e, e.currencyCode, timezone, now)}</p>}
    </li>
  );
}
