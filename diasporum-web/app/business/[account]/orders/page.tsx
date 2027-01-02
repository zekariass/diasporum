import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { MessageBuyer } from "@/components/business/message-buyer";
import { NoShop, NotYourRole } from "@/components/business/no-shop";
import { OrderDetail } from "@/components/business/order-detail";
import { ShowFromTop } from "@/components/business/show-from-top";
import { CountChart, MoneyChart } from "@/components/business/series-charts";
import {
  Card, Empty, Notice, PageBody, PageHeader, PageSkeleton, PillLink, PillRow, RangeHeading, SECONDARY, SearchForm, ShopPicker, Status,
} from "@/components/business/ui";
import { can, managesMessages, orNotFound, pickShop, requireAccount, signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { canMessageBuyer } from "@/lib/business/chats";
import { money, plural, shortTime } from "@/lib/business/format";
import { ORDER_TABS, orderFilter, orderStatus } from "@/lib/business/labels";
import { accountPath, isUuid, param } from "@/lib/business/paths";
import { toAnswer } from "@/lib/business/returns";
import { parseDays } from "@/lib/business/series";
import type { SellerOrderSummary } from "@/lib/business/types";

export const metadata: Metadata = { title: "Orders" };

type Props = PageProps<"/business/[account]/orders">;

const PAGE_SIZE = 20;

export default function OrdersPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Orders {...props} />
    </Suspense>
  );
}

async function Orders({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  const query = await searchParams;
  const shop = pickShop(account, param(query.shop));
  if (!shop) return <NoShop title="Orders" account={account.name} />;
  if (!can(shop, "ORDERS")) return <NotYourRole title="Orders" what="orders" />;

  const days = parseDays(param(query.days));
  const filter = orderFilter(param(query.filter));
  const q = param(query.q).trim().slice(0, 100);
  const cursor = param(query.cursor);
  const chosen = isUuid(param(query.order)) ? param(query.order) : null;
  const timezone = await viewerTimezone();

  const [dashboard, report, list] = await signedIn(() => Promise.all([
    api.shopDashboard(shop.id),
    api.shopDailyReport(shop.id, { days, timezone }),
    api.listOrders(shop.id, { filter, q: q || undefined, cursor: cursor || undefined, size: PAGE_SIZE }),
  ]));
  // Without a choice, wide screens show the first order next to the list; small ones only the list.
  const openId = chosen ?? list.items[0]?.id ?? null;
  const order = openId ? await orNotFound(() => api.getOrder(shop.id, openId)) : null;
  const sells = order?.allowedActions.includes("CREATE_SHIPMENT") && order.shippingAddress !== null;
  const labels = sells ? (await signedIn(() => api.shippingConfig(shop.id))).shippoAvailable : false;
  const now = new Date();

  const keep = {
    shop: account.shops.length > 1 ? shop.id : null,
    days: query.days ? days : null,
    filter: filter === "ALL" ? null : filter,
    q: q || null,
  };
  const href = (change: Record<string, string | number | null>) => accountPath(account.id, "orders", { ...keep, ...change });
  const counts: Record<string, number> = { PLACED: dashboard.newOrders };

  return (
    <>
      <PageHeader
        title="Orders"
        description={dashboard.newOrders > 0
          ? `${plural(dashboard.newOrders, "new order is", "new orders are")} waiting for you`
          : "No new orders are waiting"}
      >
        <ShopPicker shops={account.shops} current={shop.id} href={(id) => accountPath(account.id, "orders", { days: keep.days, shop: id })} />
      </PageHeader>
      <PageBody>
        <div className={`flex-col gap-5 ${chosen ? "hidden lg:flex" : "flex"}`}>
          <RangeHeading title="Sales" days={days} href={(d) => href({ days: d, cursor: cursor || null, order: chosen })} />
          <div className="grid gap-5 xl:grid-cols-2">
            {report.sales.map((s) => (
              <MoneyChart
                key={s.currencyCode}
                heading={report.sales.length > 1 ? `Sales in ${s.currencyCode}` : "Sales"}
                series={s.sales}
                currencyCode={s.currencyCode}
                exponent={s.exponent}
                days={days}
              />
            ))}
            <CountChart heading="Orders" series={report.orders} days={days} one="order" />
          </div>

          <div className="flex flex-wrap justify-between gap-3">
            <PillRow label="Which orders">
              {ORDER_TABS.map((t) => (
                <PillLink key={t.filter} href={href({ filter: t.filter === "ALL" ? null : t.filter })} active={t.filter === filter}>
                  {t.label}
                  {counts[t.filter] ? ` ${counts[t.filter]}` : ""}
                </PillLink>
              ))}
            </PillRow>
            <SearchForm
              action={accountPath(account.id, "orders")}
              label="Order number, product or recipient"
              q={q}
              keep={{ shop: keep.shop ?? undefined, days: keep.days ? String(keep.days) : undefined, filter: keep.filter ?? undefined }}
            />
          </div>
        </div>

        {list.items.length === 0 && !chosen ? (
          <Card flush>
            {q || filter !== "ALL" || cursor ? (
              <Empty title="No orders match">
                <Link href={accountPath(account.id, "orders", { shop: keep.shop, days: keep.days })} className="font-semibold text-brand-700 hover:underline">
                  Show all orders
                </Link>
              </Empty>
            ) : (
              <Empty title="No orders yet">New orders show up here as soon as a buyer has paid.</Empty>
            )}
          </Card>
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className={`min-w-0 flex-col gap-3 ${chosen ? "hidden lg:flex" : "flex"}`}>
              <Card flush>
                <ul aria-label="Orders" className="divide-y divide-line">
                  {list.items.map((o) => (
                    <OrderRow
                      key={o.id}
                      order={o}
                      href={href({ cursor: cursor || null, order: o.id })}
                      open={chosen === o.id ? "chosen" : openId === o.id ? "default" : "no"}
                      time={shortTime(o.createdAt, timezone, now)}
                    />
                  ))}
                  {list.items.length === 0 && (
                    <li>
                      <Empty title="No other orders match" />
                    </li>
                  )}
                </ul>
              </Card>
              {(cursor || list.nextCursor) && (
                <nav aria-label="Order pages" className="flex flex-wrap gap-2">
                  {cursor && <Link href={href({})} className={SECONDARY}>Newest orders</Link>}
                  {list.nextCursor && <Link href={href({ cursor: list.nextCursor })} className={SECONDARY}>Older orders</Link>}
                </nav>
              )}
            </div>
            {order && (
              <div className={`min-w-0 flex-col gap-3 lg:sticky lg:top-5 lg:max-h-[calc(100vh-40px)] lg:overflow-y-auto ${chosen ? "flex" : "hidden lg:flex"}`}>
                {chosen && <ShowFromTop key={chosen} />}
                <Link href={href({ cursor: cursor || null })} className="self-start text-sm font-semibold text-brand-700 hover:underline lg:hidden">
                  Back to all orders
                </Link>
                {/* Keyed, so that an error or a typed tracking number never carries over to another order. */}
                {param(query.print) === "failed" && <Notice tone="red" role="alert">The label couldn&apos;t be opened. Try again in a few minutes.</Notice>}
                <OrderDetail
                  key={order.id}
                  shopId={shop.id}
                  order={order}
                  buysLabels={labels}
                  labelHref={(parcel) => accountPath(account.id, `orders/${order.id}/label`, { shop: keep.shop, parcel })}
                  message={managesMessages(account) && canMessageBuyer(order.status) ? <MessageBuyer account={account.id} orderId={order.id} /> : null}
                  returnHref={(r) => accountPath(account.id, "returns", { shop: keep.shop, show: toAnswer(r) ? "TO_ANSWER" : "WAITING", open: r.id })}
                  timezone={timezone}
                  now={now}
                />
              </div>
            )}
          </div>
        )}
      </PageBody>
    </>
  );
}

/** "default": shown next to the list because it is the first one, which only happens on wide screens. */
function OrderRow({ order, href, open, time }: { order: SellerOrderSummary; href: string; open: "chosen" | "default" | "no"; time: string }) {
  const look = open === "chosen" ? "bg-brand-50" : open === "default" ? "hover:bg-background lg:bg-brand-50" : "hover:bg-background";
  return (
    <li>
      <Link href={href} scroll={false} aria-current={open === "chosen" ? "true" : undefined} className={`flex justify-between gap-3 px-5 py-3.5 ${look}`}>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="truncate text-sm font-semibold text-ink">{order.customerDisplayName}</span>
          <span className="text-[13px] leading-[18px] text-ink-soft">
            {order.sellerOrderNumber}, {plural(order.itemCount, "item")}
          </span>
          <span className="text-[13px] leading-[18px] text-ink-soft">{time}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-2">
          <span className="text-sm font-semibold tabular-nums text-ink">{money(order.total)}</span>
          <Status look={orderStatus(order.status)} />
        </span>
      </Link>
    </li>
  );
}
