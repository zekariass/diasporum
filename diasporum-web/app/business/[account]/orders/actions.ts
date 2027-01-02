"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/business/action-form";
import { attempt, pickShop, refreshDashboard, requireAccount, type Outcome } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { linesToSend, needsLabel } from "@/lib/business/orders";
import { labelProblem, packLines, parcelInput } from "@/lib/business/parcels";
import { accountPath } from "@/lib/business/paths";

/*
 * Order steps. The ids are bound by the page but still come from the browser: lib/business/api.ts
 * refuses anything that isn't a UUID, and the backend checks that the member may handle the shop's orders.
 */

/** Shows the order as it is now, also after an error: most errors mean that someone else changed it. */
function finish(result: Outcome<unknown>): ActionState {
  refreshDashboard();
  return result.ok ? {} : { error: result.error };
}

export async function accept(shopId: string, orderId: string): Promise<ActionState> {
  return finish(await attempt(() => api.acceptOrder(shopId, orderId)));
}

export async function startProcessing(shopId: string, orderId: string): Promise<ActionState> {
  return finish(await attempt(() => api.startProcessing(shopId, orderId)));
}

/** Cancels the order and refunds the buyer in full. */
export async function cancel(shopId: string, orderId: string, _state: ActionState, form: FormData): Promise<ActionState> {
  const reason = String(form.get("reason") ?? "").trim();
  if (reason.length > 500) return { error: "Keep the reason under 500 characters." };
  return finish(await attempt(() => api.cancelOrder(shopId, orderId, reason || null)));
}

/** Records one parcel with everything that is still to be sent, then marks it as sent. */
export async function send(shopId: string, orderId: string, _state: ActionState, form: FormData): Promise<ActionState> {
  const carrierName = String(form.get("carrier") ?? "").trim();
  const trackingNumber = String(form.get("tracking") ?? "").trim();
  if (!carrierName) return { error: "Say who delivers the parcel." };
  if (carrierName.length > 100 || trackingNumber.length > 100) return { error: "Keep each field under 100 characters." };

  const order = await attempt(() => api.getOrder(shopId, orderId));
  if (!order.ok) return finish(order);
  const items = linesToSend(order.data);
  if (items.length === 0) return finish({ ok: false, error: "Everything in this order was already sent." });
  const parcel = await attempt(() => api.createShipment(shopId, orderId, { items, carrierName, trackingNumber: trackingNumber || null }));
  if (!parcel.ok) return finish(parcel);
  const sent = await attempt(() => api.dispatchShipment(shopId, orderId, parcel.data.id));
  return finish(sent.ok ? sent : { ok: false, error: `The parcel was saved but not marked as sent yet. ${sent.error}` });
}

/** Marks a parcel that was prepared earlier (here or in the app) as sent. */
export async function markSent(shopId: string, orderId: string, shipmentId: string): Promise<ActionState> {
  return finish(await attempt(() => api.dispatchShipment(shopId, orderId, shipmentId)));
}

// ---------------------------------------------------------------- labels

export interface OrderTarget {
  account: string;
  shopId: string;
  orderId: string;
}

/** The pages of one order of this member, or null when the shop isn't theirs. */
async function pagesOf(target: OrderTarget) {
  const account = await requireAccount(target.account);
  const shop = pickShop(account, target.shopId);
  if (!shop || shop.id !== target.shopId) return null;
  const keep = account.shops.length > 1 ? shop.id : null;
  return {
    order: accountPath(account.id, "orders", { shop: keep, order: target.orderId }),
    prices: (parcel: string) => accountPath(account.id, `orders/${target.orderId}/label`, { shop: keep, parcel }),
  };
}

const BROKEN: ActionState = { error: "Something is off with this page. Reload it and try again." };

function labelFailed({ code, error }: { code?: string; error: string }): ActionState {
  refreshDashboard();
  return { error: code ? labelProblem(code) : error };
}

/** Saves what the parcel is like and goes on to its prices. `changing` is replaced by the new one. */
export async function describeParcel(target: OrderTarget, changing: string | null, form: unknown): Promise<ActionState> {
  const pages = await pagesOf(target);
  if (!pages) return BROKEN;
  const { shopId, orderId } = target;
  const order = await attempt(() => api.getOrder(shopId, orderId));
  if (!order.ok) return { error: order.error };
  const old = order.data.shipments.find((s) => s.id === changing && needsLabel(s));
  const built = parcelInput(form, packLines(order.data, old?.id ?? null, (i) => i.productName));
  if (!built.ok) return { error: built.error };
  if (old) {
    const removed = await attempt(() => api.removeParcel(shopId, orderId, old.id));
    if (!removed.ok) return labelFailed(removed);
  }
  const parcel = await attempt(() => api.createParcel(shopId, orderId, built.input));
  if (!parcel.ok) return labelFailed(parcel);
  refreshDashboard();
  redirect(pages.prices(parcel.data.id));
}

export async function buyLabel(target: OrderTarget, shipmentId: string, rateId: string): Promise<ActionState> {
  const pages = await pagesOf(target);
  if (!pages || typeof rateId !== "string" || !rateId || rateId.length > 200) return BROKEN;
  const bought = await attempt(() => api.buyLabel(target.shopId, target.orderId, shipmentId, rateId));
  if (!bought.ok) return labelFailed(bought);
  refreshDashboard();
  redirect(pages.order);
}

/** Gives the label back to the delivery company; the parcel waits for another one. */
export async function cancelLabel(shopId: string, orderId: string, shipmentId: string): Promise<ActionState> {
  return finish(await attempt(() => api.cancelLabel(shopId, orderId, shipmentId)));
}

export async function removeParcel(shopId: string, orderId: string, shipmentId: string): Promise<ActionState> {
  return finish(await attempt(() => api.removeParcel(shopId, orderId, shipmentId)));
}
