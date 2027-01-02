import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ParcelForm, RatesForm } from "@/components/business/label-forms";
import { NoShop, NotYourRole } from "@/components/business/no-shop";
import { Card, Empty, Notice, PageBody, PageHeader, PageSkeleton, SECONDARY } from "@/components/business/ui";
import { attempt, can, orNotFound, pickShop, requireAccount } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { country, plural } from "@/lib/business/format";
import { isPlain } from "@/lib/business/labels";
import { needsLabel } from "@/lib/business/orders";
import { labelProblem, newParcel, offeredRates, packLines, parcelSize } from "@/lib/business/parcels";
import { accountPath, param } from "@/lib/business/paths";

export const metadata: Metadata = { title: "Buy a label" };

type Props = PageProps<"/business/[account]/orders/[orderId]/label">;

export default function LabelPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Label {...props} />
    </Suspense>
  );
}

/** First the parcel, then (`?parcel=`) its prices. `?change=` describes a parcel again. */
async function Label({ params, searchParams }: Props) {
  const { account: accountId, orderId } = await params;
  const account = await requireAccount(accountId);
  const query = await searchParams;
  const shop = pickShop(account, param(query.shop));
  if (!shop) return <NoShop title="Buy a label" account={account.name} />;
  if (!can(shop, "ORDERS")) return <NotYourRole title="Buy a label" what="orders" />;
  const [order, config] = await orNotFound(() => Promise.all([api.getOrder(shop.id, orderId), api.shippingConfig(shop.id)]));

  const keep = account.shops.length > 1 ? shop.id : null;
  const back = accountPath(account.id, "orders", { shop: keep, order: order.id });
  const target = { account: account.id, shopId: shop.id, orderId: order.id };
  const header = (description: string) => (
    <PageHeader title="Buy a label" description={description} back={{ href: back, label: `Order ${order.sellerOrderNumber}` }} />
  );
  const waiting = (id: string) => order.shipments.find((s) => s.id === id && needsLabel(s)) ?? null;

  if (!config.profile || !config.shippoAvailable) {
    return (
      <>
        {header(`For ${order.customerDisplayName}`)}
        <PageBody>
          <Notice tone="amber">
            {labelProblem(config.profile ? "SHIPPING_PROVIDER_UNAVAILABLE" : "SHOP_SHIPPING_PROFILE_REQUIRED")}{" "}
            {!config.profile && can(shop, "SHOP_ADMIN") && (
              <Link href={accountPath(account.id, "products/settings/dispatch", { shop: keep })} className="font-semibold underline">Add the address</Link>
            )}
          </Notice>
        </PageBody>
      </>
    );
  }

  if (param(query.parcel)) {
    const parcel = waiting(param(query.parcel));
    // It has its label by now, or was removed.
    if (!parcel) redirect(back);
    const answer = await attempt(() => api.labelRates(shop.id, order.id, parcel.id));
    const currency = order.subtotal.currencyCode;
    const rates = answer.ok ? offeredRates(answer.data, currency) : [];
    const change = accountPath(account.id, `orders/${order.id}/label`, { shop: keep, change: parcel.id });
    return (
      <>
        {header("Prices for this parcel")}
        <PageBody>
          <div className="flex max-w-3xl flex-col gap-5">
            <Card title="The parcel" aside={<Link href={change} className={SECONDARY}>Change<span className="sr-only"> the parcel</span></Link>}>
              <p className="text-sm text-ink">{plural(parcel.items.reduce((n, i) => n + i.quantity, 0), "item")}, {parcelSize(parcel)}</p>
              {order.shippingAddress && (
                <p className="mt-1 text-sm text-muted">
                  To {[order.shippingAddress.recipientName, order.shippingAddress.city, order.shippingAddress.postalCode, country(order.shippingAddress.countryCode)].filter(Boolean).join(", ")}
                </p>
              )}
            </Card>
            {!answer.ok ? <Notice tone="red" role="alert">{labelProblem(answer.code ?? "")}</Notice>
              : rates.length > 0 ? <RatesForm target={target} parcelId={parcel.id} rates={rates} />
                : (
                  <Card flush>
                    <Empty title="No prices for this parcel">
                      {answer.data.length > 0
                        ? `Delivery companies only gave prices in other currencies than ${currency}, and those can't be bought here.`
                        : "No delivery company takes it. Check the weight, the size and the address your parcels leave from. To send it yourself, remove this parcel from the order first."}
                    </Empty>
                  </Card>
                )}
          </div>
        </PageBody>
      </>
    );
  }

  const changing = waiting(param(query.change));
  const lines = packLines(order, changing?.id ?? null, (i) => (isPlain(i.variantLabel) ? i.productName : `${i.productName}, ${i.variantLabel}`));
  if (!order.allowedActions.includes("CREATE_SHIPMENT") || !order.shippingAddress || lines.length === 0) redirect(back);
  return (
    <>
      {header("Describe the parcel to see what delivery companies ask")}
      <PageBody>
        <ParcelForm key={changing?.id ?? "new"} target={target} changing={changing?.id ?? null} lines={lines} start={newParcel(lines, changing, config.profile)} back={back} />
      </PageBody>
    </>
  );
}
