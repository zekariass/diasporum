/**
 * Buyer return-request helpers — pure functions so the payload can be unit
 * tested independently of the return form screen.
 */
import type {
  OrderItemView,
  ReturnRequestInput,
  ReturnResolution,
} from "../types/shop-types";

/** Reason codes offered in the return form (backend accepts any code ≤ 60 chars). */
export const RETURN_REASONS: readonly { code: string; label: string }[] = [
  { code: "NOT_AS_DESCRIBED", label: "Not as described" },
  { code: "DAMAGED", label: "Arrived damaged" },
  { code: "WRONG_ITEM", label: "Wrong item" },
  { code: "MISSING_PARTS", label: "Missing parts" },
  { code: "CHANGED_MIND", label: "Changed my mind" },
  { code: "OTHER", label: "Other" },
];

export const RETURN_RESOLUTIONS: readonly { key: ReturnResolution; label: string }[] = [
  { key: "REFUND", label: "Refund" },
  { key: "REPLACEMENT", label: "Replacement" },
  { key: "EXCHANGE", label: "Exchange" },
];

export const MAX_RETURN_PHOTOS = 5;

/** Per-item draft in the return form, keyed by order item id. */
export interface ReturnItemDraft {
  selected: boolean;
  quantity: number;
  resolution: ReturnResolution;
}

/**
 * Units of an item that can still be returned. The backend's `returnableQuantity` already leaves out
 * cancelled units (they were never dispatched); the cap here keeps a cancelled unit out of a return
 * even if a payload ever disagrees.
 */
export function returnableUnits(item: Pick<OrderItemView, "quantity" | "returnableQuantity" | "cancelledQuantity">): number {
  return Math.max(0, Math.min(item.returnableQuantity, item.quantity - (item.cancelledQuantity ?? 0)));
}

export function initialReturnDrafts(items: OrderItemView[]): Record<string, ReturnItemDraft> {
  return Object.fromEntries(items
    .filter((item) => returnableUnits(item) > 0)
    .map((item) => [item.id, {
      selected: false,
      quantity: returnableUnits(item),
      resolution: "REFUND" as ReturnResolution,
    }]));
}

export function returnReasonLabel(code: string | null | undefined): string {
  if (!code) return "";
  return RETURN_REASONS.find((r) => r.code === code)?.label
    ?? code.replaceAll("_", " ").toLowerCase();
}

/**
 * Builds the POST /me/seller-orders/{id}/returns body from the form state.
 * Only selected items with a positive quantity are sent, and each quantity is
 * clamped to the item's returnable quantity. Returns null when nothing valid is
 * selected or no reason is chosen.
 */
export function buildReturnRequest(
  items: OrderItemView[],
  drafts: Record<string, ReturnItemDraft>,
  reasonCode: string | null,
  description: string,
  mediaIds: string[],
): ReturnRequestInput | null {
  const reason = reasonCode?.trim();
  if (!reason) return null;
  const lines = items.flatMap((item) => {
    const draft = drafts[item.id];
    const returnable = returnableUnits(item);
    if (!draft?.selected || returnable <= 0) return [];
    const quantity = Math.min(Math.max(Math.floor(draft.quantity), 0), returnable);
    if (quantity <= 0) return [];
    return [{ orderItemId: item.id, quantity, resolution: draft.resolution }];
  });
  if (lines.length === 0) return null;
  const text = description.trim();
  return {
    reasonCode: reason.slice(0, 60),
    ...(text ? { description: text } : {}),
    items: lines,
    ...(mediaIds.length ? { mediaIds: mediaIds.slice(0, MAX_RETURN_PHOTOS) } : {}),
  };
}
