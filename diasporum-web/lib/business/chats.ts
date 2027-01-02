import type { ChatMessage, Conversation } from "./types.ts";

/** Words and rules for the messages people send to a shop, event or directory profile. */

export const CHAT_TABS = [
  { show: "ALL", label: "All", mailbox: undefined },
  { show: "SHOP", label: "Shop", mailbox: "SHOP" },
  { show: "EVENT", label: "Events", mailbox: "EVENT" },
  { show: "BUSINESS", label: "Directory", mailbox: "BUSINESS" },
  { show: "ARCHIVED", label: "Archived", mailbox: undefined },
] as const;

export const chatTab = (value: string) => CHAT_TABS.find((t) => t.show === value) ?? CHAT_TABS[0];

const ABOUT: Record<string, string> = {
  SHOP: "Your shop",
  EVENT: "Your events",
  BUSINESS: "Your directory profile",
  SERVICE: "Service requests",
  DIRECT: "Something else",
};

/** What a group of conversations is about, for the graph. Kinds without a name of their own are put together. */
export function aboutRows(mailboxes: { mailbox: string; count: number }[]): { key: string; label: string; value: number }[] {
  const rows = new Map<string, number>();
  for (const { mailbox, count } of mailboxes) {
    const key = mailbox in ABOUT ? mailbox : "DIRECT";
    rows.set(key, (rows.get(key) ?? 0) + count);
  }
  return [...rows].map(([key, value]) => ({ key, label: ABOUT[key], value })).sort((a, b) => b.value - a.value);
}

/** Whether a conversation belongs on the pages of this account; the backend already checked that the person may read it. */
export function isOfAccount(c: Conversation, businessAccountId: string | null): boolean {
  return c.self.businessAccountId === businessAccountId && (businessAccountId !== null || c.section === "MARKETPLACE");
}

/** The dashboard page of what a conversation is about, and the words for its link. Null when there is none. */
export function chatSubject(c: Conversation): { page: string; query: Record<string, string>; label: string; needs: "ORDERS" | "CATALOG_EDIT" | null } | null {
  if (!c.contextId) return null;
  const shop: Record<string, string> = c.self.publicProfileType === "SHOP" && c.self.publicProfileId ? { shop: c.self.publicProfileId } : {};
  switch (c.contextType) {
    case "SHOP_ORDER": return { page: "orders", query: { ...shop, order: c.contextId }, label: "Open order", needs: "ORDERS" };
    case "SHOP_PRODUCT": return { page: `products/${c.contextId}`, query: shop, label: "Open product", needs: "CATALOG_EDIT" };
    case "EVENT": return { page: "events", query: { event: c.contextId }, label: "Open event", needs: null };
    case "BUSINESS_PROFILE": return { page: "directory", query: { profile: c.contextId }, label: "Open profile", needs: null };
    default: return null;
  }
}

/** Written by this account rather than to it. */
export function isOwn(m: ChatMessage, self: Conversation["self"]): boolean {
  return self.businessAccountId === null
    ? m.senderBusinessAccountId === null && m.senderId === self.userId
    : m.senderBusinessAccountId === self.businessAccountId;
}

/** Files that can be sent in a message, with the word shown for each. Same list as the backend's. */
const FILES: Record<string, string> = {
  "application/pdf": "PDF",
  "application/msword": "Word document",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word document",
  "application/vnd.ms-excel": "Excel file",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel file",
  "application/vnd.ms-powerpoint": "Presentation",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "Presentation",
  "text/plain": "Text file",
};
export const FILE_TYPES = Object.keys(FILES);
export const MAX_FILES = 4;
export const fileLabel = (mimeType: string) => FILES[mimeType] ?? "File";

/** How many times 50 messages are shown, from the address. */
export function parseHistory(value: string): number {
  return /^[1-9]$|^10$/.test(value) ? Number(value) : 1;
}

/** The line under a name in the list. The backend writes "[Media]" for a photo or file, with or without words. */
export function previewLine(c: Pick<Conversation, "lastMessagePreview" | "lastMessageAt">): string {
  if (c.lastMessageAt === null) return "Nothing written yet";
  return c.lastMessagePreview === null || c.lastMessagePreview === "[Media]" ? "Photo or file" : c.lastMessagePreview;
}

/** An order's buyer can be written to once it is paid and until it is cancelled. */
export const canMessageBuyer = (orderStatus: string) => orderStatus !== "PAYMENT_PENDING" && orderStatus !== "CANCELLED";
