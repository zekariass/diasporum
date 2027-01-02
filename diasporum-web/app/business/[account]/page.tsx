import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { CountChart, MoneyChart } from "@/components/business/series-charts";
import {
  Card, DateTile, Empty, Notice, PageBody, PageHeader, PageSkeleton, RangeHeading, SECONDARY, ShareBar, ShopPicker,
} from "@/components/business/ui";
import { can, getWorkspace, ifAllowed, managesMessages, pickShop, requireAccount, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { count, eventTime, greeting, longDate } from "@/lib/business/format";
import { accountPath, param, safeTimezone } from "@/lib/business/paths";
import { parseDays } from "@/lib/business/series";
import { todayItems, type TodayItem } from "@/lib/business/today";
import type { EventDailyReport } from "@/lib/business/types";

export const metadata: Metadata = { title: "Overview" };

type Props = PageProps<"/business/[account]">;

export default function OverviewPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview {...props} />
    </Suspense>
  );
}

async function Overview({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  const query = await searchParams;
  const shop = pickShop(account, param(query.shop));
  const days = parseDays(param(query.days));
  const timezone = await viewerTimezone();
  const period = { days, timezone };
  const seesOrders = can(shop, "ORDERS");

  const [workspace, dashboard, products, sales, events, ads, directory, returns, unreadMessages] = await Promise.all([
    getWorkspace(),
    shop && ifAllowed(() => api.shopDashboard(shop.id)),
    shop && ifAllowed(() => api.productCounts(shop.id)),
    shop && (seesOrders || can(shop, "FINANCE")) ? ifAllowed(() => api.shopDailyReport(shop.id, period)) : null,
    ifAllowed(() => api.eventReport(account.businessAccountId, period)),
    ifAllowed(() => api.adReport(account.businessAccountId, period)),
    ifAllowed(() => api.directoryReport(account.businessAccountId, period)),
    shop && seesOrders ? ifAllowed(() => api.returnCounts(shop.id)) : null,
    managesMessages(account) ? ifAllowed(() => api.unreadMessages(account.businessAccountId)) : null,
  ]);

  const now = new Date();
  const items = todayItems({ shop: dashboard, seesOrders, returns, unreadMessages: unreadMessages ?? 0, events, products, ads, directory });
  const keep = { shop: shop && account.shops.length > 1 ? shop.id : null, days: query.days ? days : null };
  const topSales = sales?.sales[0];

  const graphs: { key: string; graph: ReactNode }[] = [];
  if (sales && topSales) {
    graphs.push({
      key: "sales",
      graph: <MoneyChart heading="Shop sales" series={topSales.sales} currencyCode={topSales.currencyCode} exponent={topSales.exponent} days={days} />,
    });
  } else if (sales) {
    graphs.push({ key: "orders", graph: <CountChart heading="Shop orders" series={sales.orders} days={days} one="order" /> });
  }
  if (events && events.eventCount > 0) {
    graphs.push({ key: "tickets", graph: <CountChart heading="Tickets sold" series={events.tickets} days={days} one="ticket" /> });
  }
  if (ads && ads.campaignCount > 0) {
    graphs.push({ key: "ads", graph: <CountChart heading="Ad views" series={ads.views} days={days} one="view" /> });
  }
  if (directory && directory.profileCount > 0) {
    graphs.push({
      key: "directory",
      graph: <CountChart heading="Directory enquiries" series={directory.enquiries} days={days} one="enquiry" many="enquiries" />,
    });
  }

  return (
    <>
      <PageHeader
        title={[greeting(now, timezone), workspace.name?.split(/\s+/)[0]].filter(Boolean).join(", ")}
        description={`${longDate(now, timezone)}. ${account.role ? `Here is how ${account.name} is doing.` : "Here is how your own shop, events and ads are doing."}`}
      >
        {shop && (
          <ShopPicker shops={account.shops} current={shop.id} href={(id) => accountPath(account.id, "", { ...keep, shop: id })} />
        )}
      </PageHeader>
      <PageBody>
        {shop && shop.status !== "ACTIVE" && (
          <Notice tone="amber">
            {shop.name} isn&apos;t open to buyers right now.{" "}
            {can(shop, "SHOP_ADMIN") ? (
              <Link href={accountPath(account.id, "products/settings", { shop: keep.shop })} className="font-semibold underline">See why</Link>
            ) : "Ask an owner or administrator of this business why."}
          </Notice>
        )}
        {graphs.length === 0 && !shop ? (
          <Card flush>
            <Empty title={`Nothing in ${account.role ? account.name : "your personal account"} yet`}>
              <Link href={accountPath(account.id, "events")} className="font-semibold text-brand-700 hover:underline">Create an event</Link> or{" "}
              <Link href={accountPath(account.id, "directory")} className="font-semibold text-brand-700 hover:underline">list your business</Link> here, or
              open a shop in the Dyaspor app. It shows up here straight away, and you can advertise it under{" "}
              <Link href={accountPath(account.id, "ads")} className="font-semibold text-brand-700 hover:underline">Ads</Link>.
            </Empty>
          </Card>
        ) : (
          <>
            <div className="flex flex-wrap items-start gap-5">
              <Card title="Needs you today" flush className="flex-[2_1_420px]">
                {items.length === 0 ? (
                  <Empty title="Nothing is waiting for you" />
                ) : (
                  <ul className="divide-y divide-line">
                    {items.map((item) => (
                      <TodayRow key={item.key} item={item} account={account.id} shop={keep.shop} />
                    ))}
                  </ul>
                )}
              </Card>
              {events?.nextEvent && <NextEvent event={events.nextEvent} href={accountPath(account.id, "events", { event: events.nextEvent.id })} />}
            </div>
            {graphs.length > 0 && (
              <>
                <RangeHeading title="How you are doing" days={days} href={(d) => accountPath(account.id, "", { ...keep, days: d })} />
                <div className="grid gap-5 xl:grid-cols-2">
                  {graphs.map(({ key, graph }) => (
                    <div key={key} className="min-w-0">{graph}</div>
                  ))}
                </div>
                {sales && sales.sales.length > 1 && topSales && (
                  <p className="text-[13px] text-muted">
                    Shop sales shows {topSales.currencyCode} only. Orders has a graph for every currency you sell in.
                  </p>
                )}
              </>
            )}
          </>
        )}
      </PageBody>
    </>
  );
}

function TodayRow({ item, account, shop }: { item: TodayItem; account: string; shop: string | null }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-3.5">
      <div className="min-w-0 flex-[1_1_200px]">
        <p className="text-[15px] font-semibold leading-5 text-ink">{item.title}</p>
        <p className="mt-0.5 text-[13px] leading-[18px] text-muted">{item.detail}</p>
      </div>
      {item.action && (
        <Link href={`${accountPath(account, item.action.page, { ...item.action.query, shop })}${item.action.at ? `#${item.action.at}` : ""}`} className={SECONDARY}>
          {item.action.label}
        </Link>
      )}
    </li>
  );
}

function NextEvent({ event, href }: { event: NonNullable<EventDailyReport["nextEvent"]>; href: string }) {
  const timezone = safeTimezone(event.timezone);
  const share = event.ticketsTotal > 0 ? Math.min(100, Math.round((event.ticketsSold / event.ticketsTotal) * 100)) : 0;
  return (
    <Card
      title="Next event"
      aside={<Link href={href} className="text-[13px] font-semibold text-brand-700 hover:underline">See event</Link>}
      className="flex-[1_1_280px]"
    >
      <div className="flex items-center gap-3.5">
        <DateTile startsAt={event.startsAt} timezone={timezone} />
        <div className="min-w-0">
          <p className="text-base font-semibold leading-[22px] text-ink">{event.title}</p>
          <p className="mt-0.5 text-[13px] leading-[18px] text-muted">
            {eventTime(event.startsAt, event.endsAt, timezone)}
            {event.locationName ? `, ${event.locationName}` : ""}
          </p>
        </div>
      </div>
      {event.ticketed && (
        <div className="mt-4">
          <p className="flex justify-between gap-3 text-sm">
            <span className="font-semibold text-ink">
              {count(event.ticketsSold)} of {count(event.ticketsTotal)} tickets sold
            </span>
            <span className="text-muted">{share}%</span>
          </p>
          <div className="mt-2"><ShareBar part={event.ticketsSold} whole={event.ticketsTotal} /></div>
        </div>
      )}
    </Card>
  );
}
