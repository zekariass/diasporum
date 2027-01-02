import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { pauseProduct, publishProduct } from "./actions";
import { ActionForm } from "@/components/business/action-form";
import { Bars } from "@/components/business/bars";
import { NoShop } from "@/components/business/no-shop";
import {
  Card, Empty, PRIMARY, PageBody, PageHeader, PageSkeleton, PillLink, PillRow, RangeHeading, SECONDARY, SearchForm, ShopPicker, Status, Thumb,
} from "@/components/business/ui";
import { can, pickShop, requireAccount, signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { count, money, plural, shortDate } from "@/lib/business/format";
import { PRODUCT_TABS, productStatus, productTab } from "@/lib/business/labels";
import { accountPath, param } from "@/lib/business/paths";
import { parseDays } from "@/lib/business/series";
import type { SellerProductRow, SoldRow } from "@/lib/business/types";

export const metadata: Metadata = { title: "Products" };

type Props = PageProps<"/business/[account]/products">;

const PAGE_SIZE = 25;

export default function ProductsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Products {...props} />
    </Suspense>
  );
}

async function Products({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  const query = await searchParams;
  const shop = pickShop(account, param(query.shop));
  if (!shop) return <NoShop title="Products" account={account.name} />;

  const days = parseDays(param(query.days));
  const show = productTab(param(query.show));
  const q = param(query.q).trim().slice(0, 100);
  const cursor = param(query.cursor);
  const currency = /^[A-Z]{3}$/.test(param(query.currency)) ? param(query.currency) : undefined;
  const timezone = await viewerTimezone();
  const seesSales = can(shop, "ORDERS") || can(shop, "FINANCE");

  const [counts, list, sold, daily] = await signedIn(() => Promise.all([
    api.productCounts(shop.id),
    api.listProducts(shop.id, {
      status: show === "ALL" || show === "LOW_STOCK" ? undefined : show,
      lowStock: show === "LOW_STOCK" || undefined,
      q: q || undefined,
      cursor: cursor || undefined,
      size: PAGE_SIZE,
    }),
    seesSales ? api.shopProductReport(shop.id, { days, timezone, currency }) : null,
    can(shop, "FINANCE") ? api.shopDailyReport(shop.id, { days, timezone }) : null,
  ]));
  const now = new Date();
  const currencies = daily?.sales.map((s) => s.currencyCode) ?? [];

  const keep = {
    shop: account.shops.length > 1 ? shop.id : null,
    days: query.days ? days : null,
    currency: currency ?? null,
    show: show === "ALL" ? null : show,
    q: q || null,
  };
  const href = (change: Record<string, string | number | null>) => accountPath(account.id, "products", { ...keep, ...change });
  const number = (tab: string) => (tab === "ALL" ? counts.total : tab === "LOW_STOCK" ? counts.lowStock : counts.byStatus[tab] ?? 0);
  // Tabs without products would only add noise; the main three and the open one always show.
  const tabs = PRODUCT_TABS.filter((t) => t.show === show || ["ALL", "PUBLISHED", "LOW_STOCK"].includes(t.show) || number(t.show) > 0);
  const mayPublish = can(shop, "LISTING_LIFECYCLE");

  return (
    <>
      <PageHeader title="Products" description={`${plural(counts.total, "product")} in your shop`}>
        <ShopPicker shops={account.shops} current={shop.id} href={(id) => accountPath(account.id, "products", { days: keep.days, shop: id })} />
        {seesSales && <Link href={accountPath(account.id, "products/codes", { shop: keep.shop })} className={SECONDARY}>Discount codes</Link>}
        <Link href={accountPath(account.id, "products/reviews", { shop: keep.shop })} className={SECONDARY}>Reviews</Link>
        {can(shop, "SHOP_ADMIN") && <Link href={accountPath(account.id, "products/settings", { shop: keep.shop })} className={SECONDARY}>Shop settings</Link>}
        {can(shop, "CATALOG_EDIT") && (
          <Link href={accountPath(account.id, "products/new", { shop: keep.shop })} className={PRIMARY}>Add product</Link>
        )}
      </PageHeader>
      <PageBody>
        {sold && (
          <>
            <RangeHeading title="What sells" days={days} href={(d) => href({ days: d, cursor: cursor || null })} />
            {currencies.length > 1 && (
              <PillRow label="Currency">
                {currencies.map((c) => (
                  <PillLink key={c} href={href({ currency: c, cursor: cursor || null })} active={c === sold.currencyCode}>{c}</PillLink>
                ))}
              </PillRow>
            )}
            {sold.products.length === 0 ? (
              <Card flush>
                <Empty title="Nothing sold in this time">Your best sellers show up here.</Empty>
              </Card>
            ) : (
              <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <Card title="Best sellers" aside={<span className="text-[13px] text-muted">{sold.currencyCode ? "By sales" : "By number sold"}</span>}>
                  <Bars rows={soldBars(sold.products)} />
                </Card>
                <Card title={sold.currencyCode ? "Sales by category" : "Sold by category"}>
                  <Bars rows={soldBars(sold.categories)} />
                </Card>
              </div>
            )}
          </>
        )}

        <div className="flex flex-wrap justify-between gap-3">
          <PillRow label="Which products">
            {tabs.map((t) => (
              <PillLink key={t.show} href={href({ show: t.show === "ALL" ? null : t.show })} active={t.show === show}>
                {t.label} {count(number(t.show))}
              </PillLink>
            ))}
          </PillRow>
          <SearchForm
            action={accountPath(account.id, "products")}
            label="Search products"
            q={q}
            keep={{
              shop: keep.shop ?? undefined, days: keep.days ? String(keep.days) : undefined,
              currency, show: keep.show ?? undefined,
            }}
          />
        </div>

        <Card flush>
          {list.items.length === 0 ? (
            q || show !== "ALL" || cursor ? (
              <Empty title="No products match">
                <Link href={href({ show: null, q: null })} className="font-semibold text-brand-700 hover:underline">Show all products</Link>
              </Empty>
            ) : (
              <Empty title="No products yet">{can(shop, "CATALOG_EDIT") ? "Add your first product to start selling." : "Products show up here once they are added."}</Empty>
            )
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[13px] text-muted">
                  <th scope="col" className="px-5 py-3 font-medium">Product</th>
                  <th scope="col" className="hidden px-3 py-3 font-medium md:table-cell">Status</th>
                  <th scope="col" className="hidden px-3 py-3 text-right font-medium sm:table-cell">Price</th>
                  <th scope="col" className="hidden px-3 py-3 text-right font-medium sm:table-cell">In stock</th>
                  <th scope="col" className="hidden px-3 py-3 font-medium xl:table-cell">Changed</th>
                  <th scope="col" className="px-5 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.items.map((p) => (
                  <ProductRow
                    key={p.id}
                    product={p}
                    shopId={shop.id}
                    href={accountPath(account.id, `products/${p.id}`, { shop: keep.shop })}
                    changed={shortDate(p.updatedAt, timezone, now)}
                    mayPublish={mayPublish}
                  />
                ))}
              </tbody>
            </table>
          )}
        </Card>
        {(cursor || list.nextCursor) && (
          <nav aria-label="Product pages" className="flex flex-wrap gap-2">
            {cursor && <Link href={href({})} className={SECONDARY}>First page</Link>}
            {list.nextCursor && <Link href={href({ cursor: list.nextCursor })} className={SECONDARY}>More products</Link>}
          </nav>
        )}
      </PageBody>
    </>
  );
}

function soldBars(rows: SoldRow[]) {
  return rows.map((r, i) => ({
    key: r.id ?? `${i}`,
    label: r.name,
    text: r.sales ? money(r.sales) : `${count(r.units)} sold`,
    value: r.sales ? r.sales.amountMinor : r.units,
  }));
}

function ProductRow({ product: p, shopId, href, changed, mayPublish }: {
  product: SellerProductRow;
  shopId: string;
  href: string;
  changed: string;
  mayPublish: boolean;
}) {
  const price = p.price ? money(p.price) : "No price";
  const stock = <span className={p.lowStock ? "font-semibold text-amber-800" : ""}>{p.lowStock ? `${count(p.stockOnHand)}, low` : count(p.stockOnHand)}</span>;
  return (
    <tr>
      <td className="w-full py-3 pl-5 pr-2 sm:w-auto sm:px-5">
        <div className="flex items-center gap-3">
          <Thumb url={p.imageUrl} />
          <div className="min-w-0">
            <Link href={href} className="font-semibold text-ink hover:text-brand-700 hover:underline">{p.name}</Link>
            {p.categoryName && <p className="text-[13px] text-muted">{p.categoryName}</p>}
            {/* The columns that don't fit on a phone. */}
            <p className="mt-1 text-[13px] text-ink-soft sm:hidden">{price}, {stock} in stock</p>
            <p className="mt-1.5 md:hidden"><Status look={productStatus(p.status)} /></p>
          </div>
        </div>
      </td>
      <td className="hidden px-3 py-3 md:table-cell"><Status look={productStatus(p.status)} /></td>
      <td className="hidden whitespace-nowrap px-3 py-3 text-right tabular-nums text-ink sm:table-cell">{price}</td>
      <td className="hidden whitespace-nowrap px-3 py-3 text-right tabular-nums text-ink sm:table-cell">{stock}</td>
      <td className="hidden whitespace-nowrap px-3 py-3 text-muted xl:table-cell">{changed}</td>
      <td className="py-3 pr-5 sm:pl-5">
        <div className="flex justify-end gap-2">
          {mayPublish && ["PUBLISHED", "OUT_OF_STOCK"].includes(p.status) && (
            <ActionForm action={pauseProduct.bind(null, shopId, p.id)} label="Pause" busy="Pausing…" className="items-end max-sm:hidden" />
          )}
          {mayPublish && p.status === "PAUSED" && (
            <ActionForm action={publishProduct.bind(null, shopId, p.id)} label="Put on sale" busy="Saving…" className="items-end max-sm:hidden" />
          )}
          <Link href={href} className={SECONDARY}>
            Edit<span className="sr-only"> {p.name}</span>
          </Link>
        </div>
      </td>
    </tr>
  );
}
