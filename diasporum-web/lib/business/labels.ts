/** Status words and what they look like. No imports: unit-tested directly by Node's test runner. */

export type Tone = "violet" | "amber" | "green" | "red" | "grey";

export interface StatusLook {
  label: string;
  tone: Tone;
}

const ORDER: Record<string, StatusLook> = {
  PAYMENT_PENDING: { label: "Waiting for payment", tone: "grey" },
  PLACED: { label: "New", tone: "violet" },
  ACCEPTED: { label: "To send", tone: "amber" },
  PROCESSING: { label: "Getting ready", tone: "amber" },
  PARTIALLY_DISPATCHED: { label: "Partly sent", tone: "amber" },
  DISPATCHED: { label: "Sent", tone: "grey" },
  DELIVERED: { label: "Delivered", tone: "green" },
  CANCEL_REQUESTED: { label: "Cancel requested", tone: "amber" },
  CANCELLED: { label: "Cancelled", tone: "red" },
  RETURN_REQUESTED: { label: "Return requested", tone: "amber" },
  PARTIALLY_RETURNED: { label: "Partly returned", tone: "grey" },
  RETURNED: { label: "Returned", tone: "grey" },
  PARTIALLY_REFUNDED: { label: "Partly refunded", tone: "grey" },
  REFUNDED: { label: "Refunded", tone: "grey" },
};

/** Null for a review everyone can read. */
export function reviewStatus(status: string): StatusLook | null {
  if (status === "PUBLISHED") return null;
  return status === "PENDING_REVIEW" ? { label: "Being checked", tone: "amber" } : { label: "Not shown to buyers", tone: "grey" };
}

const PRODUCT: Record<string, StatusLook> = {
  DRAFT: { label: "Draft", tone: "grey" },
  PENDING_REVIEW: { label: "In review", tone: "amber" },
  PUBLISHED: { label: "On sale", tone: "green" },
  PAUSED: { label: "Paused", tone: "grey" },
  OUT_OF_STOCK: { label: "Out of stock", tone: "red" },
  ARCHIVED: { label: "Archived", tone: "grey" },
  REJECTED: { label: "Not approved", tone: "red" },
};

const SHIPMENT: Record<string, StatusLook> = {
  LABEL_PENDING: { label: "Waiting for a label", tone: "amber" },
  LABEL_CREATED: { label: "Label ready", tone: "amber" },
  READY_TO_DISPATCH: { label: "Ready to send", tone: "amber" },
  IN_TRANSIT: { label: "On its way", tone: "grey" },
  OUT_FOR_DELIVERY: { label: "Out for delivery", tone: "grey" },
  DELIVERED: { label: "Delivered", tone: "green" },
  FAILED: { label: "Delivery failed", tone: "red" },
  RETURNED_TO_SENDER: { label: "Coming back to you", tone: "red" },
  LOST: { label: "Lost", tone: "red" },
  CANCELLED: { label: "Cancelled", tone: "grey" },
};

/** An event in the organiser's list. `soldOut`: every ticket is gone. */
export function eventStatus(
  e: { status: string; cancelledAt: string | null; startsAt: string; endsAt: string | null; onSale: boolean; soldOut: boolean },
  now: Date,
): StatusLook {
  if (e.cancelledAt) return { label: "Cancelled", tone: "red" };
  if (e.status === "DRAFT") return { label: "Draft", tone: "grey" };
  if (new Date(e.endsAt ?? e.startsAt) < now) return { label: "Finished", tone: "grey" };
  if (e.status !== "PUBLISHED") return look({}, e.status);
  if (e.onSale) return { label: "On sale", tone: "green" };
  return e.soldOut ? { label: "Sold out", tone: "violet" } : { label: "Published", tone: "green" };
}

/** Guest list tabs: people with a ticket, and the answers of people without one. */
export const GUEST_TABS = [
  { show: "TICKETS", label: "Ticket holders" },
  { show: "GOING", label: "Going" },
  { show: "INTERESTED", label: "Interested" },
  { show: "WAITLISTED", label: "Waiting list" },
] as const;

export type GuestTab = (typeof GUEST_TABS)[number]["show"];

function look(table: Record<string, StatusLook>, status: string): StatusLook {
  const words = status.toLowerCase().replace(/_/g, " ");
  return table[status] ?? { label: words.charAt(0).toUpperCase() + words.slice(1), tone: "grey" };
}

export const orderStatus = (status: string) => look(ORDER, status);
export const productStatus = (status: string) => look(PRODUCT, status);
export const shipmentStatus = (status: string) => look(SHIPMENT, status);

const ROLES: Record<string, string> = {
  OWNER: "owner",
  ADMINISTRATOR: "administrator",
  EDITOR: "editor",
  LISTING_MANAGER: "listing manager",
  BILLING_MANAGER: "billing manager",
};

export function roleLabel(role: string): string {
  return ROLES[role] ?? role.toLowerCase().replace(/_/g, " ");
}

/** "Listing manager" */
export function roleName(role: string): string {
  const label = roleLabel(role);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Order list tabs: the backend filter and the word shown. */
export const ORDER_TABS = [
  { filter: "ALL", label: "All" },
  { filter: "PLACED", label: "New" },
  { filter: "TO_SEND", label: "To send" },
  { filter: "DISPATCHED", label: "Sent" },
  { filter: "DELIVERED", label: "Delivered" },
  { filter: "RETURN_REQUESTED", label: "Returns" },
  { filter: "CANCELLED", label: "Cancelled" },
] as const;

export function orderFilter(value: unknown): string {
  return ORDER_TABS.find((t) => t.filter === value)?.filter ?? "ALL";
}

/** Product list tabs; LOW_STOCK is a view across statuses, the rest are product statuses. */
export const PRODUCT_TABS = [
  { show: "ALL", label: "All" },
  { show: "PUBLISHED", label: "On sale" },
  { show: "LOW_STOCK", label: "Low stock" },
  { show: "OUT_OF_STOCK", label: "Out of stock" },
  { show: "PENDING_REVIEW", label: "In review" },
  { show: "REJECTED", label: "Not approved" },
  { show: "PAUSED", label: "Paused" },
  { show: "DRAFT", label: "Drafts" },
  { show: "ARCHIVED", label: "Archived" },
] as const;

export function productTab(value: unknown): string {
  return PRODUCT_TABS.find((t) => t.show === value)?.show ?? "ALL";
}

/** Whether an option's name says nothing: products without sizes or colours have one called "Default". */
export function isPlain(variantLabel: string | null): boolean {
  return !variantLabel?.trim() || variantLabel.trim() === "Default";
}

export const CONDITIONS = [
  { value: "NEW", label: "New" },
  { value: "LIKE_NEW", label: "Like new" },
  { value: "USED_GOOD", label: "Used, good" },
  { value: "USED_FAIR", label: "Used, fair" },
  { value: "REFURBISHED", label: "Refurbished" },
  { value: "OTHER", label: "Other" },
] as const;

const PUBLISH_ISSUES: Record<string, string> = {
  SHOP_NOT_ACTIVE: "Your shop isn't open yet. Finish it under Products, Shop settings.",
  SELLER_NOT_ACTIVE: "Your seller account is still being reviewed.",
  CATEGORY_INACTIVE: "This category is no longer used. Choose another.",
  MEDIA_REQUIRED: "Add at least one photo.",
  MEDIA_PROCESSING: "The photos are still being prepared. Try again in a minute.",
  VARIANT_REQUIRED: "Add at least one option to buy.",
  PRICE_REQUIRED_FOR_ENABLED_MARKET: "Add a price.",
  MARKET_REQUIRED: "The shop's country isn't open for selling yet.",
};

/** Why a product can't go on sale, in words. `names` maps attribute keys to their labels. */
export function publishIssue(code: string, names: Record<string, string> = {}): string {
  const [kind, key] = code.split(":");
  if (key && kind.startsWith("REQUIRED_")) return `Fill in "${names[key] ?? key.replace(/[_-]/g, " ")}".`;
  return PUBLISH_ISSUES[code] ?? "Something is still missing. Check the details.";
}
