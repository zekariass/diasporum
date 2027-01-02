import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { changeCode } from "./actions";
import { Bars } from "@/components/business/bars";
import { CodeBoard, type CodeExtras } from "@/components/business/code-board";
import { CodeButtons } from "@/components/business/code-buttons";
import { NoShop, NotYourRole } from "@/components/business/no-shop";
import { RemoveButton } from "@/components/business/remove-button";
import { CountChart, MoneyChart } from "@/components/business/series-charts";
import { Card, Empty, PRIMARY, PageBody, PageHeader, PageSkeleton, RangeHeading, ShopPicker } from "@/components/business/ui";
import { can, pickShop, requireAccount, signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { codeOfShop, codeTab, times, usableText, type Code } from "@/lib/business/codes";
import { currencyExponent } from "@/lib/business/currency";
import { money } from "@/lib/business/format";
import { accountPath, param } from "@/lib/business/paths";
import { parseDays } from "@/lib/business/series";
import type { Money } from "@/lib/business/types";

export const metadata: Metadata = { title: "Discount codes" };

type Props = PageProps<"/business/[account]/products/codes">;

export default function DiscountCodesPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DiscountCodes {...props} />
    </Suspense>
  );
}

async function DiscountCodes({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  const query = await searchParams;
  const shop = pickShop(account, param(query.shop));
  if (!shop) return <NoShop title="Discount codes" account={account.name} />;
  if (!can(shop, "ORDERS") && !can(shop, "FINANCE")) return <NotYourRole title="Discount codes" what="discount codes" />;

  const days = parseDays(param(query.days));
  const timezone = await viewerTimezone();
  const [stored, report, market] = await signedIn(() => Promise.all([
    api.discountCodes(shop.id),
    api.discountReport(shop.id, { days, timezone }),
    api.market(shop.primaryMarketCountryId),
  ]));
  const now = new Date();
  const codes = stored.map(codeOfShop);
  const manages = can(shop, "SHOP_ADMIN");
  const used = report.codes.filter((c) => c.orders > 0);

  const shopParam = account.shops.length > 1 ? shop.id : null;
  const keep = { shop: shopParam, days: query.days ? days : null };
  const href = (change: Record<string, string | number | null | undefined>) => accountPath(account.id, "products/codes", { ...keep, ...change });
  const currency = market.defaultCurrency;
  const amount = (amountMinor: number): Money => ({ amountMinor, currencyCode: currency, exponent: currencyExponent(currency) });

  const extras = (c: Code): CodeExtras => {
    const source = stored.find((d) => d.id === c.id)!;
    const totals = report.codes.find((r) => r.id === c.id)?.totals ?? [];
    const sum = (of: "sold" | "moneyOff") => (!report.financeVisible ? null : (totals.length > 0 ? totals.map((t) => t[of]) : [amount(0)]).map(money).join(" and "));
    const tab = codeTab(c, now);
    const here = href({ open: c.id });
    return {
      buttons: (
        <CodeButtons
          code={c.code}
          here={here}
          editHref={null}
          turn={!manages || tab === "ENDED" ? null : { on: tab === "PAUSED", action: changeCode.bind(null, shop.id, c.id, tab === "PAUSED" ? "on" : "pause") }}
        />
      ),
      sold: sum("sold"),
      moneyOff: sum("moneyOff"),
      scope: { label: "Smallest order", text: source.minimumOrderAmountMinor ? money(amount(source.minimumOrderAmountMinor)) : "None" },
      remove: manages && tab !== "ENDED" ? (
        <RemoveButton
          label="End code"
          busyLabel="Ending…"
          question={`End ${c.code}?`}
          detail="Buyers can't use it any more. Orders already placed keep their discount."
          note="A shop code can't be changed once it is made. End it and make a new one instead."
          action={changeCode.bind(null, shop.id, c.id, "end")}
          next={here}
        />
      ) : null,
    };
  };

  return (
    <>
      <PageHeader
        title="Discount codes"
        description={usableText(codes.filter((c) => codeTab(c, now) === "ACTIVE").length)}
        back={{ href: accountPath(account.id, "products", { shop: shopParam }), label: "Products" }}
      >
        <ShopPicker shops={account.shops} current={shop.id} href={(id) => accountPath(account.id, "products/codes", { days: keep.days, shop: id })} />
        {manages && <Link href={accountPath(account.id, "products/codes/new", { shop: shopParam })} className={PRIMARY}>New code</Link>}
      </PageHeader>
      <PageBody>
        {codes.length === 0 ? (
          <Card flush>
            <Empty title="No discount codes yet">
              {manages ? "Make a code, share it with your customers, and see here how often it is used." : "An owner or administrator of this business can make one."}
            </Empty>
          </Card>
        ) : (
          <>
            {/* On phones the codes come first, and how they are doing after them. */}
            <div className={`order-last flex-col gap-5 lg:order-none ${param(query.open) ? "hidden lg:flex" : "flex"}`}>
              <RangeHeading title="How codes are doing" days={days} href={(d) => href({ days: d, show: param(query.show), open: param(query.open) })} />
              <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
                <CountChart heading="Orders with a code" series={report.orders} days={days} one="order" />
                {report.moneyOff.map((m) => (
                  <MoneyChart
                    key={m.currencyCode}
                    heading={report.moneyOff.length > 1 ? `Money off in ${m.currencyCode}` : "Money off"}
                    series={m.sales}
                    currencyCode={m.currencyCode}
                    exponent={m.exponent}
                    days={days}
                    note="Free delivery isn't counted here."
                  />
                ))}
                <Card title="Which codes people use">
                  {used.length === 0
                    ? <p className="text-sm text-muted">Nobody used a code in this time.</p>
                    : <Bars rows={used.slice(0, 6).map((c) => ({ key: c.id, label: c.code, text: times(c.orders), value: c.orders }))} />}
                </Card>
              </div>
            </div>
            <CodeBoard codes={codes} show={param(query.show)} open={param(query.open)} href={href} timezone={timezone} now={now} extras={extras} />
          </>
        )}
      </PageBody>
    </>
  );
}
