"use server";

import type { ActionState } from "@/components/business/action-form";
import { attempt, refreshDashboard, type Outcome } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { linesToSend } from "@/lib/business/orders";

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
