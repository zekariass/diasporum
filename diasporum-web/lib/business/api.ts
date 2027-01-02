import "server-only";
import { apiFetch, type ApiRequest } from "@/lib/api/server";
import { isApiError } from "@/lib/api/types";
import { seg } from "./access";
import type {
  AdDailyReport, AttributeDefinition, Category, DirectoryDailyReport, EventCategory, EventDailyReport, EventDetail, GuestPage,
  InventoryRow, ManagedEventPage, Market, MyCommunity, Page, ParticipantPage, ProductCounts, SellerOrderDetail,
  SellerOrderSummary, SellerProduct, SellerProductRow, Shipment, ShopDailyReport, ShopDashboard, ShopProductReport,
  SingleEventReport, TicketSales, TicketSettings, TicketSummary, TicketType,
} from "./types";

const shopPath = (shopId: string) => `/shop/seller/shops/${seg(shopId)}`;
const orderPath = (shopId: string, orderId: string) => `${shopPath(shopId)}/orders/${seg(orderId)}`;
const eventPath = (eventId: string) => `/events/${seg(eventId)}`;
const productPath = (shopId: string, productId: string) => `${shopPath(shopId)}/products/${seg(productId)}`;

// ---------------------------------------------------------------- reports

interface ReportQuery {
  days: number;
  timezone: string;
}

/** The browser may know a timezone the backend doesn't; the figures then use UTC days. */
async function report<T>(path: string, query: NonNullable<ApiRequest["query"]>): Promise<T> {
  try {
    return await apiFetch<T>(path, { query });
  } catch (e) {
    if (!isApiError(e) || e.code !== "INVALID_TIMEZONE") throw e;
    return apiFetch<T>(path, { query: { ...query, timezone: "UTC" } });
  }
}

export const shopDailyReport = (shopId: string, q: ReportQuery) =>
  report<ShopDailyReport>(`${shopPath(shopId)}/reports/daily`, { ...q });
export const shopProductReport = (shopId: string, q: ReportQuery & { currency?: string }) =>
  report<ShopProductReport>(`${shopPath(shopId)}/reports/products`, { ...q });
export const eventReport = (businessAccountId: string | null, q: ReportQuery) =>
  report<EventDailyReport>("/me/events/reports/daily", { ...q, businessAccountId });
export const singleEventReport = (eventId: string, q: ReportQuery) =>
  report<SingleEventReport>(`${eventPath(eventId)}/reports/daily`, { ...q });
export const adReport = (businessAccountId: string | null, q: ReportQuery) =>
  report<AdDailyReport>("/ads/reports/daily", { ...q, businessAccountId });
export const directoryReport = (businessAccountId: string | null, q: ReportQuery) =>
  report<DirectoryDailyReport>("/me/businesses/reports/daily", { ...q, businessAccountId });

export const shopDashboard = (shopId: string) => apiFetch<ShopDashboard>(`${shopPath(shopId)}/dashboard`);

// ---------------------------------------------------------------- orders

export const listOrders = (shopId: string, query: { filter: string; q?: string; cursor?: string; size: number }) =>
  apiFetch<Page<SellerOrderSummary>>(`${shopPath(shopId)}/orders`, { query });
export const getOrder = (shopId: string, orderId: string) => apiFetch<SellerOrderDetail>(orderPath(shopId, orderId));
export const acceptOrder = (shopId: string, orderId: string) =>
  apiFetch<SellerOrderDetail>(`${orderPath(shopId, orderId)}/accept`, { method: "POST" });
export const startProcessing = (shopId: string, orderId: string) =>
  apiFetch<SellerOrderDetail>(`${orderPath(shopId, orderId)}/processing`, { method: "POST" });
export const cancelOrder = (shopId: string, orderId: string, reason: string | null) =>
  apiFetch<SellerOrderDetail>(`${orderPath(shopId, orderId)}/cancel`, { method: "POST", body: { reason } });
export const createShipment = (
  shopId: string,
  orderId: string,
  body: { items: { orderItemId: string; quantity: number }[]; carrierName: string; trackingNumber: string | null },
) => apiFetch<Shipment>(`${orderPath(shopId, orderId)}/shipments`, { method: "POST", body: { mode: "EXTERNAL", ...body } });
export const dispatchShipment = (shopId: string, orderId: string, shipmentId: string) =>
  apiFetch<SellerOrderDetail>(`${orderPath(shopId, orderId)}/shipments/${seg(shipmentId)}/dispatch`, { method: "POST" });

// ---------------------------------------------------------------- products

export const productCounts = (shopId: string) => apiFetch<ProductCounts>(`${shopPath(shopId)}/products/counts`);
export const listProducts = (
  shopId: string,
  query: { status?: string; lowStock?: boolean; q?: string; cursor?: string; size: number },
) => apiFetch<Page<SellerProductRow>>(`${shopPath(shopId)}/products`, { query });
export const getProduct = (shopId: string, productId: string) => apiFetch<SellerProduct>(productPath(shopId, productId));
export const createProduct = (shopId: string, body: unknown) =>
  apiFetch<SellerProduct>(`${shopPath(shopId)}/products`, { method: "POST", body });
export const updateProduct = (shopId: string, productId: string, body: unknown) =>
  apiFetch<SellerProduct>(productPath(shopId, productId), { method: "PUT", body });
export const changeProduct = (shopId: string, productId: string, change: "publish" | "pause") =>
  apiFetch<SellerProduct>(`${productPath(shopId, productId)}/${change}`, { method: "POST" });

export const categories = () => apiFetch<Category[]>("/shop/categories", { query: { all: true, languageCode: "en" } });
export const categoryAttributes = (categoryId: string) =>
  apiFetch<AttributeDefinition[]>(`/shop/categories/${seg(categoryId)}/attributes`);
export const market = (countryId: string) => apiFetch<Market>(`/shop/markets/${seg(countryId)}`);

// ---------------------------------------------------------------- stock

export const inventory = (shopId: string, q: string) =>
  apiFetch<InventoryRow[]>(`${shopPath(shopId)}/inventory`, { query: { q } });
export const stockLocations = (shopId: string) =>
  apiFetch<{ id: string; name: string; status: string }[]>(`${shopPath(shopId)}/locations`);
export const adjustStock = (
  shopId: string,
  body: { variantId: string; locationId: string; delta: number; reason: string | null; lowStockThreshold: number | null },
) => apiFetch<InventoryRow>(`${shopPath(shopId)}/inventory/adjustments`, { method: "POST", body: { ...body, movementType: "ADJUSTMENT" } });

// ---------------------------------------------------------------- events

export const managedEvents = (businessAccountId: string | null, query: { page: number; size: number }) =>
  apiFetch<ManagedEventPage>("/me/events/managed", { query: { ...query, businessAccountId } });
export const getEvent = (eventId: string) => apiFetch<EventDetail>(eventPath(eventId));
export const createEvent = (body: unknown) => apiFetch<EventDetail>("/events", { method: "POST", body });
export const updateEvent = (eventId: string, body: unknown) => apiFetch<EventDetail>(eventPath(eventId), { method: "PATCH", body });
export const publishEvent = (eventId: string) => apiFetch<EventDetail>(`${eventPath(eventId)}/publish`, { method: "POST" });
/** Where the cover can be seen for a while; null without one, or when photos can't be reached. */
export const eventCover = (eventId: string) =>
  apiFetch<{ downloadUrl: string }>(`${eventPath(eventId)}/cover/download-url`).then((c) => c.downloadUrl, (e: unknown) => {
    if (isApiError(e) && e.status !== 401) return null;
    throw e;
  });
/** Categories for events in a country, with those used everywhere. */
export const eventCategories = (countryId: string) =>
  apiFetch<{ items: EventCategory[] }>("/events/categories", { query: { countryId } }).then((c) => c.items);
/** The communities the signed-in person belongs to, the main one first. */
export async function myCommunities(): Promise<MyCommunity[]> {
  const access = await apiFetch<{ defaultCommunityId: string | null; communities: MyCommunity[] }>("/communities/my-access");
  const main = (c: MyCommunity) => (c.communityId === access.defaultCommunityId ? 0 : 1);
  return access.communities.sort((a, b) => main(a) - main(b) || a.communityName.localeCompare(b.communityName, "en"));
}
export const eventParticipants = (eventId: string, query: { status: string; page: number; size: number }) =>
  apiFetch<ParticipantPage>(`${eventPath(eventId)}/participants`, { query });

// ---------------------------------------------------------------- tickets

const ticketingPath = (eventId: string) => `${eventPath(eventId)}/ticketing`;

export const ticketSettings = (eventId: string) => apiFetch<TicketSettings>(ticketingPath(eventId));
export const saveTicketSettings = (eventId: string, body: unknown) =>
  apiFetch<TicketSettings>(ticketingPath(eventId), { method: "PUT", body });
export const ticketTypes = (eventId: string) =>
  apiFetch<{ items: TicketType[] }>(`${ticketingPath(eventId)}/ticket-types`).then((t) => t.items);
export const createTicketType = (eventId: string, body: unknown) =>
  apiFetch<TicketType>(`${ticketingPath(eventId)}/ticket-types`, { method: "POST", body });
export const updateTicketType = (eventId: string, typeId: string, body: unknown) =>
  apiFetch<TicketType>(`${ticketingPath(eventId)}/ticket-types/${seg(typeId)}`, { method: "PATCH", body });
/** A ticket that was ever bought or reserved is switched off instead. */
export const removeTicketType = (eventId: string, typeId: string) =>
  apiFetch<unknown>(`${ticketingPath(eventId)}/ticket-types/${seg(typeId)}`, { method: "DELETE" });
export const ticketSummary = (eventId: string) => apiFetch<TicketSummary>(`${ticketingPath(eventId)}/summary`);
export const ticketSales = (eventId: string) => apiFetch<TicketSales>(`${ticketingPath(eventId)}/sales-breakdown`);
export const ticketGuests = (eventId: string, query: { q?: string; page: number; size: number }) =>
  apiFetch<GuestPage>(`${ticketingPath(eventId)}/guests`, { query });
