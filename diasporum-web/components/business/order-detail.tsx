import Link from "next/link";
import type { ReactNode } from "react";
import { accept, cancel, cancelLabel, markSent, removeParcel, send, startProcessing } from "@/app/business/[account]/orders/actions";
import { country, longDate, money, plural, shortTime } from "@/lib/business/format";
import { isPlain, orderStatus, shipmentStatus } from "@/lib/business/labels";
import { canMarkSent, canPrintLabel, canRemoveParcel, linesToSend, needsLabel, sendBy } from "@/lib/business/orders";
import { reasonLabel, toAnswer, waitingForParcel } from "@/lib/business/returns";
import type { Money, SellerOrderDetail, Shipment } from "@/lib/business/types";
import { ActionForm } from "./action-form";
import { AskFirst } from "./ask-first";
import { INPUT, Notice, PRIMARY, SECONDARY, Status, Thumb } from "./ui";

/** One order: what to do next, what is in it, where it goes and what it pays. */
export function OrderDetail({ shopId, order, buysLabels, labelHref, message, returnHref, timezone, now }: {
  shopId: string;
  order: SellerOrderDetail;
  /** Labels are sold for this order. */
  buysLabels: boolean;
  /** The page to buy a label: for a parcel that waits for one, or for a new one. */
  labelHref: (parcel: string | null) => string;
  /** Opens the chat with the buyer; null when it can't be opened. */
  message: ReactNode;
  returnHref: (item: { id: string; status: string }) => string;
  timezone: string;
  now: Date;
}) {
  const due = sendBy(order, now);
  const may = (action: string) => order.allowedActions.includes(action);
  const left = linesToSend(order);
  const waitsForAnswer = may("ACCEPT");
  const maySend = !waitsForAnswer && may("CREATE_SHIPMENT") && left.length > 0;
  const back = order.returns.find((r) => toAnswer(r) || waitingForParcel(r));

  return (
    <section aria-label={`Order ${order.sellerOrderNumber}`} className="min-w-0 rounded-2xl border border-line bg-white">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-bold text-ink">Order {order.sellerOrderNumber}</h2>
            <Status look={orderStatus(order.status)} />
          </div>
          <p className="mt-1 text-sm text-muted">
            {order.customerDisplayName}. {shortTime(order.createdAt, timezone, now)}.
            {due && (
              <span className={due.late ? "font-semibold text-rose-700" : ""}>
                {" "}
                {due.late ? "Should have been sent by" : "Send by"} {longDate(new Date(due.at), timezone)}.
              </span>
            )}
          </p>
        </div>
        {waitsForAnswer && (
          <ActionForm action={accept.bind(null, shopId, order.id)} label="Accept order" busy="Accepting…" primary />
        )}
        {order.status === "ACCEPTED" && (
          <ActionForm action={startProcessing.bind(null, shopId, order.id)} label="Start getting it ready" busy="Saving…" />
        )}
      </div>

      <div className="flex flex-col gap-6 p-5">
        {back && (
          <Notice tone="amber">
            {toAnswer(back) ? `${order.customerDisplayName} wants to send this back` : `${order.customerDisplayName} is sending this back`}.{" "}
            {reasonLabel(back.reasonCode)}. Your money for this order is on hold until the return is finished.{" "}
            <Link href={returnHref(back)} className="font-semibold underline">{toAnswer(back) ? "Answer the return" : "Open the return"}</Link>
          </Notice>
        )}

        <ul className="flex flex-col gap-3.5">
          {order.items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <Thumb url={item.imageUrl} />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">
                    {item.productName}
                    {isPlain(item.variantLabel) ? "" : `, ${item.variantLabel}`}
                  </p>
                  <p className="text-[13px] text-muted">
                    Quantity {item.quantity}
                    {item.quantity > 1 ? `, ${money(item.unitPrice)} each` : ""}
                    {item.cancelledQuantity > 0 ? `, ${item.cancelledQuantity} cancelled` : ""}
                  </p>
                </div>
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-ink">{money(item.lineTotal)}</span>
            </li>
          ))}
        </ul>

        {maySend && (
          <Part title="Send this order">
            {buysLabels && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-xl border border-line px-4 py-3.5">
                <p className="min-w-0 flex-[1_1_240px] text-sm leading-[22px] text-ink-soft">
                  <strong className="block text-ink">Buy a label here</strong>
                  Compare what delivery companies ask. The price comes off your earnings.
                </p>
                <Link href={labelHref(null)} className={PRIMARY}>See prices</Link>
              </div>
            )}
            {buysLabels && <p className="mb-2.5 text-sm font-semibold text-ink">Or send it yourself</p>}
            <ActionForm action={send.bind(null, shopId, order.id)} label="Mark as sent" busy="Saving…" primary={!buysLabels}>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
                  Delivered by
                  <input name="carrier" required maxLength={100} placeholder="Delivery company" className={INPUT} />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
                  Tracking number, if you have one
                  <input name="tracking" maxLength={100} autoComplete="off" className={INPUT} />
                </label>
              </div>
              <p className="text-[13px] text-muted">
                This covers everything still to be sent, and the buyer is told it is on its way.
              </p>
            </ActionForm>
          </Part>
        )}

        {order.shipments.length > 0 && (
          <Part title={order.shipments.length > 1 ? "Parcels" : "Parcel"}>
            <ul className="flex flex-col gap-3">
              {order.shipments.map((s) => (
                <Parcel key={s.id} shipment={s} shopId={shopId} orderId={order.id} labelHref={labelHref(s.id)} />
              ))}
            </ul>
          </Part>
        )}

        <div className="grid gap-6 sm:grid-cols-2">
          <Part title="Send to">
            {order.shippingAddress ? <Address address={order.shippingAddress} /> : <p className="text-sm text-muted">No address on this order.</p>}
            {order.shippingMethodName && <p className="mt-2 text-sm text-muted">{order.shippingMethodName}</p>}
            {message && <div className="mt-3">{message}</div>}
          </Part>
          <Part title="Payment">
            <Payment order={order} />
          </Part>
        </div>

        {may("CANCEL") && (
          <details className="border-t border-line pt-4">
            <summary className="cursor-pointer text-sm font-semibold text-rose-700">Can&apos;t take this order?</summary>
            <ActionForm action={cancel.bind(null, shopId, order.id)} label="Cancel and refund the buyer" busy="Cancelling…" className="mt-3">
              <p className="text-sm text-ink-soft">The buyer gets {money(total(order))} back. This can&apos;t be undone.</p>
              <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
                Reason, if you want to give one
                <input name="reason" maxLength={500} className={INPUT} />
              </label>
            </ActionForm>
          </details>
        )}
      </div>
    </section>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-semibold text-ink">{title}</h3>
      {children}
    </div>
  );
}

function Parcel({ shipment, shopId, orderId, labelHref }: { shipment: Shipment; shopId: string; orderId: string; labelHref: string }) {
  const units = shipment.items.reduce((n, l) => n + l.quantity, 0);
  // Only web addresses: the link comes from whoever recorded the parcel.
  const link = shipment.trackingUrl && /^https?:\/\//i.test(shipment.trackingUrl) ? shipment.trackingUrl : null;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
          {(!needsLabel(shipment) && [shipment.carrierName, shipment.serviceName].filter(Boolean).join(", ")) || "Parcel"}
          <Status look={shipmentStatus(shipment.status)} />
        </p>
        <p className="mt-1 break-words text-[13px] text-muted">
          {plural(units, "item")}
          {shipment.trackingNumber && (
            <>
              , tracking{" "}
              {link ? (
                <a href={link} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-700 hover:underline">
                  {shipment.trackingNumber}
                </a>
              ) : (
                shipment.trackingNumber
              )}
            </>
          )}
        </p>
      </div>
      <div className="flex flex-wrap items-start gap-2 empty:hidden">
        {needsLabel(shipment) && <Link href={labelHref} prefetch={false} className={PRIMARY}>Choose a label</Link>}
        {canPrintLabel(shipment) && (
          <a href={`/business/label?${new URLSearchParams({ shop: shopId, order: orderId, parcel: shipment.id })}`} target="_blank" rel="noopener noreferrer" className={shipment.status === "LABEL_CREATED" ? PRIMARY : SECONDARY}>
            Print label<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
        {canMarkSent(shipment) && <ActionForm action={markSent.bind(null, shopId, orderId, shipment.id)} label="Mark as sent" busy="Saving…" />}
      </div>
      {shipment.status === "LABEL_CREATED" && canPrintLabel(shipment) && (
        <AskFirst
          label="Cancel label"
          busyLabel="Cancelling…"
          question="Cancel this label?"
          detail="Only cancel a label you haven't used. You get back what it cost, and the parcel waits for another label."
          action={cancelLabel.bind(null, shopId, orderId, shipment.id)}
        />
      )}
      {canRemoveParcel(shipment) && (
        <AskFirst
          label="Remove parcel"
          busyLabel="Removing…"
          question="Remove this parcel?"
          detail="What is in it can then go into another parcel."
          action={removeParcel.bind(null, shopId, orderId, shipment.id)}
        />
      )}
    </li>
  );
}

function Address({ address }: { address: NonNullable<SellerOrderDetail["shippingAddress"]> }) {
  const town = [address.city, address.region, address.postalCode].filter(Boolean).join(", ");
  const lines = [address.recipientName, address.line1, address.line2, town, country(address.countryCode), address.phone];
  return (
    <address className="text-sm not-italic leading-6 text-ink-soft">
      {lines.filter(Boolean).map((line, i) => (
        <span key={i} className="block">{line}</span>
      ))}
    </address>
  );
}

/** What the buyer paid this shop. */
function total(order: SellerOrderDetail): Money {
  const { subtotal, shipping, discount, tax } = order;
  return { ...subtotal, amountMinor: subtotal.amountMinor + shipping.amountMinor - discount.amountMinor + tax.amountMinor };
}

function Payment({ order }: { order: SellerOrderDetail }) {
  const { subtotal, shipping, discount, tax, commission, sellerNet } = order;
  const less = (m: Money) => `−${money(m)}`;
  return (
    <dl className="flex flex-col gap-1.5 text-sm">
      <Line label="Items" value={money(subtotal)} />
      {discount.amountMinor > 0 && <Line label="Discount" value={less(discount)} />}
      <Line label="Delivery" value={money(shipping)} />
      {tax.amountMinor > 0 && <Line label="Tax" value={money(tax)} />}
      <Line label="Order total" value={money(total(order))} strong />
      {order.financeVisible && commission && <Line label="Dyaspor fee" value={less(commission)} />}
      {order.financeVisible && order.platformTaxMinor > 0 && (
        <Line label="Tax paid by Dyaspor" value={less({ ...tax, amountMinor: order.platformTaxMinor })} />
      )}
      {order.financeVisible && sellerNet && <Line label="You receive" value={money(sellerNet)} strong />}
      {order.refundStatus === "REFUNDED" && <p className="text-[13px] text-muted">The buyer was refunded in full.</p>}
      {order.refundStatus === "PARTIALLY_REFUNDED" && <p className="text-[13px] text-muted">Part of this was refunded to the buyer.</p>}
    </dl>
  );
}

function Line({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "font-semibold text-ink" : "text-ink-soft"}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
