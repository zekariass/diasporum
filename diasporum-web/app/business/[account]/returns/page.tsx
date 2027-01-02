import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Bars } from "@/components/business/bars";
import { MessageBuyer } from "@/components/business/message-buyer";
import { NoShop, NotYourRole } from "@/components/business/no-shop";
import { ProblemDetail, ReturnDetail } from "@/components/business/return-detail";
import { CountChart, MoneyChart } from "@/components/business/series-charts";
import { ShowFromTop } from "@/components/business/show-from-top";
import {
  Card, Empty, PageBody, PageHeader, PageSkeleton, PillLink, PillRow, RangeHeading, SECONDARY, ShopPicker, Status,
} from "@/components/business/ui";
import { can, managesMessages, orNotFound, pickShop, requireAccount, signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { count, money, plural, shortTime } from "@/lib/business/format";
import type { StatusLook } from "@/lib/business/labels";
import { accountPath, isUuid, param } from "@/lib/business/paths";
import { RETURN_TABS, atStake, problemStatus, reasonLabel, returnStatus, returnTab, tabCount, type ReturnTab } from "@/lib/business/returns";
import { parseDays } from "@/lib/business/series";
import type { BuyerProblem, Money, SellerReturn } from "@/lib/business/types";

export const metadata: Metadata = { title: "Returns" };

type Props = PageProps<"/business/[account]/returns">;

const PAGE_SIZE = 20;

const NOTHING: Record<ReturnTab, string> = {
  TO_ANSWER: "You have answered every return",
  WAITING: "You aren't waiting for any parcels",
  FINISHED: "No finished returns yet",
  PROBLEMS: "No buyer has reported a problem",
};

export default function ReturnsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Returns {...props} />
    </Suspense>
  );
}

/** Open problems all come first, because they have a deadline; the ones from before follow page by page. */
async function problems(shopId: string, cursor: string): Promise<{ items: BuyerProblem[]; nextCursor: string | null }> {
  const closed = api.listProblems(shopId, { filter: "CLOSED", cursor: cursor || undefined, size: PAGE_SIZE });
  if (cursor) return closed;
  const open: BuyerProblem[] = [];
  let next: string | null = null;
  do {
    const part: { items: BuyerProblem[]; nextCursor: string | null } = await api.listProblems(shopId, { filter: "OPEN", cursor: next ?? undefined, size: 50 });
    open.push(...part.items);
    next = part.nextCursor;
  } while (next && open.length < 1000);
  const rest = await closed;
  return { items: [...open, ...rest.items], nextCursor: rest.nextCursor };
}

async function Returns({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  const query = await searchParams;
  const shop = pickShop(account, param(query.shop));
  if (!shop) return <NoShop title="Returns" account={account.name} />;
  if (!can(shop, "ORDERS")) return <NotYourRole title="Returns" what="returns" />;

  const days = parseDays(param(query.days));
  const cursor = param(query.cursor);
  const timezone = await viewerTimezone();
  const counts = await signedIn(() => api.returnCounts(shop.id));
  const tab = returnTab(param(query.show), counts);
  const chosen = isUuid(param(query.open)) ? param(query.open) : null;

  const [report, returns, cases] = await signedIn(() => Promise.all([
    api.shopReturnReport(shop.id, { days, timezone }),
    tab === "PROBLEMS" ? null : api.listReturns(shop.id, { filter: tab, cursor: cursor || undefined, size: PAGE_SIZE }),
    tab === "PROBLEMS" ? problems(shop.id, cursor) : null,
  ]));
  const list = returns ?? cases ?? { items: [], nextCursor: null };
  // Without a choice, wide screens show the first one next to the list; small ones only the list.
  const openId = chosen ?? list.items[0]?.id ?? null;
  const [item, problem] = await Promise.all([
    openId && tab !== "PROBLEMS" ? orNotFound(() => api.getReturn(shop.id, openId)) : null,
    openId && tab === "PROBLEMS" ? orNotFound(() => api.getProblem(shop.id, openId)) : null,
  ]);
  const shown = item ?? problem;
  const now = new Date();

  const keep = { shop: account.shops.length > 1 ? shop.id : null, days: query.days ? days : null, show: tab };
  const href = (change: Record<string, string | number | null>) => accountPath(account.id, "returns", { ...keep, ...change });
  const waiting = [
    counts.toAnswer > 0 ? plural(counts.toAnswer, "return") : "",
    counts.problemsToAnswer > 0 ? plural(counts.problemsToAnswer, "problem") : "",
  ].filter(Boolean).join(" and ");
  const details = shown && {
    shopId: shop.id,
    orderHref: accountPath(account.id, "orders", { shop: keep.shop, order: shown.sellerOrderId }),
    message: managesMessages(account) ? <MessageBuyer account={account.id} orderId={shown.sellerOrderId} /> : null,
    timezone,
    now,
  };

  return (
    <>
      <PageHeader title="Returns" description={waiting ? `${waiting} waiting for your answer` : "Nothing is waiting for your answer"}>
        <ShopPicker shops={account.shops} current={shop.id} href={(id) => accountPath(account.id, "returns", { days: keep.days, shop: id })} />
      </PageHeader>
      <PageBody>
        <div className={`flex-col gap-5 ${chosen ? "hidden lg:flex" : "flex"}`}>
          <RangeHeading title="Returns over time" days={days} href={(d) => href({ days: d, cursor: cursor || null, open: chosen })} />
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <CountChart heading="Returns asked for" series={report.requested} days={days} one="return" />
            {report.refunded.map((r) => (
              <MoneyChart
                key={r.currencyCode}
                heading={report.refunded.length > 1 ? `Refunded for returns in ${r.currencyCode}` : "Refunded for returns"}
                series={r.sales}
                currencyCode={r.currencyCode}
                exponent={r.exponent}
                days={days}
              />
            ))}
            <CountChart heading="Problems reported" series={report.problems} days={days} one="problem" />
            <Card title="Why people send things back">
              {report.reasons.length === 0
                ? <p className="text-sm text-muted">Nobody asked to send anything back in this time.</p>
                : <Bars rows={report.reasons.map((r) => ({ key: r.reasonCode, label: reasonLabel(r.reasonCode), text: count(r.count), value: r.count }))} />}
            </Card>
          </div>

          <PillRow label="Which returns">
            {RETURN_TABS.map((t) => (
              <PillLink key={t.show} href={href({ show: t.show })} active={t.show === tab}>
                {t.label}
                {tabCount(t.show, counts) > 0 && t.show !== "FINISHED" ? ` ${count(tabCount(t.show, counts))}` : ""}
              </PillLink>
            ))}
          </PillRow>
        </div>

        {list.items.length === 0 && !chosen ? (
          <Card flush>
            <Empty title={cursor ? "Nothing older" : NOTHING[tab]}>
              {cursor
                ? <Link href={href({})} className="font-semibold text-brand-700 hover:underline">Show the newest</Link>
                : tab === "PROBLEMS"
                  ? "Buyers can report one when an order never arrives or isn't right. Diasporum then decides after hearing you both."
                  : tab === "TO_ANSWER" && "New ones show up here as soon as a buyer asks."}
            </Empty>
          </Card>
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className={`min-w-0 flex-col gap-3 ${chosen ? "hidden lg:flex" : "flex"}`}>
              <Card flush>
                <ul aria-label={tab === "PROBLEMS" ? "Problems" : "Returns"} className="divide-y divide-line">
                  {(returns?.items ?? []).map((r: SellerReturn) => (
                    <Row
                      key={r.id}
                      href={href({ cursor: cursor || null, open: r.id })}
                      open={chosen === r.id ? "chosen" : openId === r.id ? "default" : "no"}
                      name={r.customerDisplayName}
                      line={r.items.length === 1 ? r.items[0].productName : plural(r.items.reduce((n, i) => n + i.quantity, 0), "item")}
                      reason={reasonLabel(r.reasonCode)}
                      time={shortTime(r.requestedAt, timezone, now)}
                      amount={atStake(r)}
                      look={returnStatus(r)}
                    />
                  ))}
                  {(cases?.items ?? []).map((p) => (
                    <Row
                      key={p.id}
                      href={href({ cursor: cursor || null, open: p.id })}
                      open={chosen === p.id ? "chosen" : openId === p.id ? "default" : "no"}
                      name={p.customerDisplayName}
                      line={`Order ${p.sellerOrderNumber}`}
                      reason={reasonLabel(p.reasonCode)}
                      time={shortTime(p.createdAt, timezone, now)}
                      amount={p.refunded ?? p.disputedAmount}
                      look={problemStatus(p)}
                    />
                  ))}
                  {list.items.length === 0 && <li><Empty title={NOTHING[tab]} /></li>}
                </ul>
              </Card>
              {(cursor || list.nextCursor) && (
                <nav aria-label="Pages" className="flex flex-wrap gap-2">
                  {cursor && <Link href={href({})} className={SECONDARY}>Newest</Link>}
                  {list.nextCursor && <Link href={href({ cursor: list.nextCursor })} className={SECONDARY}>Older</Link>}
                </nav>
              )}
            </div>
            {details && (
              <div className={`min-w-0 flex-col gap-3 lg:sticky lg:top-5 lg:max-h-[calc(100vh-40px)] lg:overflow-y-auto ${chosen ? "flex" : "hidden lg:flex"}`}>
                {chosen && <ShowFromTop key={chosen} />}
                <Link href={href({ cursor: cursor || null })} className="self-start text-sm font-semibold text-brand-700 hover:underline lg:hidden">
                  {tab === "PROBLEMS" ? "Back to all problems" : "Back to all returns"}
                </Link>
                {/* Keyed, so that an error or a typed answer never carries over to another one. */}
                {item && <ReturnDetail key={item.id} item={item} {...details} />}
                {problem && <ProblemDetail key={problem.id} item={problem} {...details} />}
              </div>
            )}
          </div>
        )}
      </PageBody>
    </>
  );
}

/** "default": shown next to the list because it is the first one, which only happens on wide screens. */
function Row({ href, open, name, line, reason, time, amount, look }: {
  href: string;
  open: "chosen" | "default" | "no";
  name: string;
  line: string;
  reason: string;
  time: string;
  amount: Money | null;
  look: StatusLook;
}) {
  const color = open === "chosen" ? "bg-brand-50" : open === "default" ? "hover:bg-background lg:bg-brand-50" : "hover:bg-background";
  return (
    <li>
      <Link href={href} scroll={false} aria-current={open === "chosen" ? "true" : undefined} className={`flex justify-between gap-3 px-5 py-3.5 ${color}`}>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="truncate text-sm font-semibold text-ink">{name}</span>
          <span className="truncate text-[13px] leading-[18px] text-ink-soft">{line}</span>
          <span className="text-[13px] leading-[18px] text-ink-soft">{reason}, {time}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-2">
          {amount && <span className="text-sm font-semibold tabular-nums text-ink">{money(amount)}</span>}
          <Status look={look} />
        </span>
      </Link>
    </li>
  );
}
