import "server-only";
import { apiFetch, type ApiRequest } from "@/lib/api/server";
import { isApiError } from "@/lib/api/types";
import type { CampaignView } from "@/lib/ads/types";
import { seg } from "./access";
import type { SHOP_RULES } from "./shop-settings";
import type {
  AdCheckout, AdDailyReport, AdDeposit, AdFunding, AdMetricRow, AdPricing, AttributeDefinition, BusinessLocation, BuyerProblem, BuyerReview, Category,
  ChatMessage, Conversation, ConversationReport, ConversationThread, DirectoryDailyReport, DirectoryProfile, DiscountCode, EventCategory, EventDailyReport,
  EventDetail, EventMoney, EventMoneyReport, EventPayoutAccount, GuestPage, InventoryRow, LabelRate, ManagedEventPage, Market, MyCommunity, OwnPost, Page, PayoutFields,
  ParticipantPage, Place, ProductCounts, ProfileDetail, PromoCode, PromoCodeReport, RatingSummary, RefundRequest, ReturnCounts, Review, SellerOrderDetail, SellerOrderSummary,
  SellerProduct, SellerProductRow, SellerReturn, SellerShopDetail, Shipment, ShippingConfig, ShippingMethod, ShippingProfile, ShippingZone, ShopCodeReport, ShopCommunity, ShopDailyReport, ShopDashboard, ShopEarnings, ShopMoneyReport, ShopPayoutSettings,
  ShopProductReport, ShopReturnReport, ShopReviewReport, SingleEventReport, TeamMember, TicketOrderPage, TicketRefundReport, TicketSales, TicketSettings,
  TicketSummary, TicketType,
} from "./types";

const shopPath = (shopId: string) => `/shop/seller/shops/${seg(shopId)}`;
const orderPath = (shopId: string, orderId: string) => `${shopPath(shopId)}/orders/${seg(orderId)}`;
const eventPath = (eventId: string) => `/events/${seg(eventId)}`;
const profilePath = (profileId: string) => `/businesses/${seg(profileId)}`;
const productPath = (shopId: string, productId: string) => `${shopPath(shopId)}/products/${seg(productId)}`;

/** The address of a picture, or null: a page still works without its pictures. */
const orNone = (picture: Promise<{ downloadUrl: string }>) => picture.then((p) => p.downloadUrl, (e: unknown) => {
  if (isApiError(e) && e.status !== 401) return null;
  throw e;
});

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

export const profileReport = (profileId: string, q: ReportQuery) =>
  report<DirectoryDailyReport>(`${profilePath(profileId)}/reports/daily`, { ...q });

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
/** A parcel that waits for a label. Its items are taken until it gets one or is removed. */
export const createParcel = (shopId: string, orderId: string, body: { items: { orderItemId: string; quantity: number }[]; packages: unknown[] }) =>
  apiFetch<Shipment>(`${orderPath(shopId, orderId)}/shipments`, { method: "POST", body: { mode: "SHIPPO", ...body } });
const parcelPath = (shopId: string, orderId: string, shipmentId: string) => `${orderPath(shopId, orderId)}/shipments/${seg(shipmentId)}`;
/** Asks the delivery companies again, which ends the prices they gave before. */
export const labelRates = (shopId: string, orderId: string, shipmentId: string) => apiFetch<LabelRate[]>(`${parcelPath(shopId, orderId, shipmentId)}/rates`);
export const buyLabel = (shopId: string, orderId: string, shipmentId: string, rateId: string) =>
  apiFetch<Shipment>(`${parcelPath(shopId, orderId, shipmentId)}/label`, { method: "POST", body: { rateId } });
/** Where the label can be opened for a short while. */
export const labelFile = (shopId: string, orderId: string, shipmentId: string) => apiFetch<{ url: string }>(`${parcelPath(shopId, orderId, shipmentId)}/label`);
export const cancelLabel = (shopId: string, orderId: string, shipmentId: string) =>
  apiFetch<Shipment>(`${parcelPath(shopId, orderId, shipmentId)}/label`, { method: "DELETE" });
export const removeParcel = (shopId: string, orderId: string, shipmentId: string) =>
  apiFetch<SellerOrderDetail>(`${parcelPath(shopId, orderId, shipmentId)}/cancel`, { method: "POST" });
export const dispatchShipment = (shopId: string, orderId: string, shipmentId: string) =>
  apiFetch<SellerOrderDetail>(`${orderPath(shopId, orderId)}/shipments/${seg(shipmentId)}/dispatch`, { method: "POST" });

// ---------------------------------------------------------------- returns and problems

export const shopReturnReport = (shopId: string, q: ReportQuery) =>
  report<ShopReturnReport>(`${shopPath(shopId)}/reports/returns`, { ...q });
export const returnCounts = (shopId: string) => apiFetch<ReturnCounts>(`${shopPath(shopId)}/returns/counts`);
export const listReturns = (shopId: string, query: { filter: string; cursor?: string; size: number }) =>
  apiFetch<Page<SellerReturn>>(`${shopPath(shopId)}/returns`, { query });
export const getReturn = (shopId: string, returnId: string) => apiFetch<SellerReturn>(`${shopPath(shopId)}/returns/${seg(returnId)}`);
export const decideReturn = (shopId: string, returnId: string, body: { approve: boolean; decisionReason: string | null }) =>
  apiFetch<unknown>(`${shopPath(shopId)}/returns/${seg(returnId)}/decision`, { method: "POST", body });
/** Records that the parcel arrived and gives this much back; 0 when no money is due. */
export const receiveReturn = (shopId: string, returnId: string, refundAmountMinor: number) =>
  apiFetch<unknown>(`${shopPath(shopId)}/returns/${seg(returnId)}/receive`, { method: "POST", body: { refundAmountMinor } });
export const listProblems = (shopId: string, query: { filter: "OPEN" | "CLOSED"; cursor?: string; size: number }) =>
  apiFetch<Page<BuyerProblem>>(`${shopPath(shopId)}/cases`, { query });
export const getProblem = (shopId: string, caseId: string) => apiFetch<BuyerProblem>(`${shopPath(shopId)}/cases/${seg(caseId)}`);
export const answerProblem = (shopId: string, caseId: string, response: string) =>
  apiFetch<BuyerProblem>(`${shopPath(shopId)}/cases/${seg(caseId)}/response`, { method: "POST", body: { response } });

// ---------------------------------------------------------------- messages

const chatPath = (chatId: string) => `/conversations/${seg(chatId)}`;
/** A business's own inbox; for the personal account only the chats about what the person sells or runs themselves. */
const inbox = (businessAccountId: string | null) => (businessAccountId === null ? { sellerSide: true } : { businessAccountId });

export const conversations = (
  businessAccountId: string | null,
  query: { mailbox?: string; archivedOnly?: boolean; cursor?: string; size: number },
) => apiFetch<Page<Conversation>>("/conversations", { query: { ...inbox(businessAccountId), ...query } });
export const unreadMessages = (businessAccountId: string | null) =>
  apiFetch<{ messages: number }>("/conversations/unread-count", { query: inbox(businessAccountId) }).then((u) => u.messages);
export const conversationReport = (businessAccountId: string | null, q: ReportQuery) =>
  report<ConversationReport>("/conversations/reports/daily", { ...q, businessAccountId });
export const getConversation = (chatId: string) => apiFetch<ConversationThread>(chatPath(chatId));
/** Newest first. */
export const chatMessages = (chatId: string, query: { beforeSeq?: string; size: number }) =>
  apiFetch<Page<ChatMessage>>(`${chatPath(chatId)}/messages`, { query });
/** The chat with the buyer of an order; opens the one there already is. */
export const orderConversation = (orderId: string, actingBusinessAccountId: string | null) =>
  apiFetch<Conversation>("/conversations", { method: "POST", body: { contextType: "SHOP_ORDER", contextId: seg(orderId), actingBusinessAccountId } });
export const sendMessage = (chatId: string, body: { body: string; clientMessageId: string; attachmentIds: string[] }) =>
  apiFetch<ChatMessage>(`${chatPath(chatId)}/messages`, { method: "POST", body });
export const markChatRead = (chatId: string) => apiFetch<unknown>(`${chatPath(chatId)}/read`, { method: "POST", body: {} });
export const archiveChat = (chatId: string, archived: boolean) =>
  apiFetch<void>(`${chatPath(chatId)}/archive`, { method: archived ? "POST" : "DELETE" });
/** Where a photo or file of a message can be fetched for a few minutes. */
export const chatFile = (chatId: string, messageId: string, assetId: string) =>
  apiFetch<{ downloadUrl: string }>(`${chatPath(chatId)}/messages/${seg(messageId)}/attachments/${seg(assetId)}/download-url`, { method: "POST" })
    .then((f) => f.downloadUrl);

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

// ---------------------------------------------------------------- discount codes

/** Newest first, at most 200. */
export const discountCodes = (shopId: string) => apiFetch<DiscountCode[]>(`${shopPath(shopId)}/discounts`);
export const discountReport = (shopId: string, q: ReportQuery) =>
  report<ShopCodeReport>(`${shopPath(shopId)}/reports/discounts`, { ...q });
export const createDiscount = (shopId: string, body: unknown) =>
  apiFetch<DiscountCode>(`${shopPath(shopId)}/discounts`, { method: "POST", body });
/** CANCELLED is for good to the dashboard, like in the app. */
export const changeDiscount = (shopId: string, codeId: string, status: "ACTIVE" | "PAUSED" | "CANCELLED") =>
  apiFetch<DiscountCode>(`${shopPath(shopId)}/discounts/${seg(codeId)}/status`, { method: "POST", body: { status } });

// ---------------------------------------------------------------- shop reviews

export const shopReviews = (shopId: string, query: { unanswered: boolean; cursor?: string; size: number }) =>
  apiFetch<{ items: BuyerReview[]; nextCursor: string | null }>(`${shopPath(shopId)}/reviews`, { query });
export const productReviews = (shopId: string, query: { cursor?: string; size: number }) =>
  apiFetch<{ items: BuyerReview[]; nextCursor: string | null }>(`${shopPath(shopId)}/product-reviews`, { query });
export const shopReviewReport = (shopId: string, query: { days: number; timezone: string }) =>
  apiFetch<ShopReviewReport>(`${shopPath(shopId)}/reports/reviews`, { query });
export const replyToShopReview = (shopId: string, reviewId: string, response: string) =>
  apiFetch<void>(`${shopPath(shopId)}/reviews/${seg(reviewId)}/response`, { method: "POST", body: { response } });

// ---------------------------------------------------------------- shop settings

const send = <T>(path: string, method: "POST" | "PUT", body?: unknown) => apiFetch<T>(path, { method, body });

export const shopDetail = (shopId: string) => apiFetch<SellerShopDetail>(shopPath(shopId));
/** Replaces the name and description; `showOriginTown` stays as it is when left out. */
export const updateShop = (shopId: string, body: { name: string; description: string | null; showOriginTown?: boolean }) =>
  send<SellerShopDetail>(shopPath(shopId), "PUT", body);
/** Replaces the logo, cover and photos. */
export const updateShopMedia = (shopId: string, body: unknown) => send<SellerShopDetail>(`${shopPath(shopId)}/media`, "PUT", body);
/** `submit` also opens a paused shop again. */
export const moveShop = (shopId: string, to: "pause" | "submit") => send<SellerShopDetail>(`${shopPath(shopId)}/${to}`, "POST");
export const updateShopPolicy = (shopId: string, policyType: (typeof SHOP_RULES)[number]["type"], text: string) =>
  send<SellerShopDetail>(`${shopPath(shopId)}/policies/${policyType}`, "PUT", { text });
/** Home first. */
export const shopCommunities = (shopId: string) => apiFetch<ShopCommunity[]>(`${shopPath(shopId)}/communities`);
export const saveShopCommunities = (shopId: string, body: { communityIds: string[]; homeCommunityId: string | null }) =>
  send<ShopCommunity[]>(`${shopPath(shopId)}/communities`, "PUT", body);
export const shippingConfig = (shopId: string) => apiFetch<ShippingConfig>(`${shopPath(shopId)}/shipping`);
export const updateDispatch = (shopId: string, body: unknown) => send<ShippingProfile>(`${shopPath(shopId)}/shipping/profile`, "PUT", body);
/** Adds a delivery area (`zoneId` null) or changes one. */
export const saveZone = (shopId: string, zoneId: string | null, body: unknown) => (zoneId === null
  ? send<ShippingZone>(`${shopPath(shopId)}/shipping/zones`, "POST", body)
  : send<ShippingZone>(`${shopPath(shopId)}/shipping/zones/${seg(zoneId)}`, "PUT", body));
/** With its ways to deliver. */
export const deleteZone = (shopId: string, zoneId: string) => apiFetch<void>(`${shopPath(shopId)}/shipping/zones/${seg(zoneId)}`, { method: "DELETE" });
/** Adds a way to deliver to an area (`methodId` null) or changes one. */
export const saveMethod = (shopId: string, zoneId: string, methodId: string | null, body: unknown) => (methodId === null
  ? send<ShippingMethod>(`${shopPath(shopId)}/shipping/zones/${seg(zoneId)}/methods`, "POST", body)
  : send<ShippingMethod>(`${shopPath(shopId)}/shipping/methods/${seg(methodId)}`, "PUT", body));
export const deleteMethod = (shopId: string, methodId: string) => apiFetch<void>(`${shopPath(shopId)}/shipping/methods/${seg(methodId)}`, { method: "DELETE" });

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
/** Tells everyone who is going; buyers get all their money back. */
export const cancelEvent = (eventId: string, reason: string | null) =>
  apiFetch<EventDetail>(`${eventPath(eventId)}/cancel`, { method: "POST", body: { reason } });
export const deleteEvent = (eventId: string) => apiFetch<void>(eventPath(eventId), { method: "DELETE" });
export const eventCover = (eventId: string) => orNone(apiFetch<{ downloadUrl: string }>(`${eventPath(eventId)}/cover/download-url`));
/** Categories for events in a country, with those used everywhere. */
export const eventCategories = (countryId: string) =>
  apiFetch<{ items: EventCategory[] }>("/events/categories", { query: { countryId } }).then((c) => c.items);
/** The communities the signed-in person belongs to, the main one first. */
export const hasPremium = () => apiFetch<{ premium: boolean }>("/me/billing/benefits").then((b) => b.premium);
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
const promoPath = (eventId: string, codeId: string) => `${ticketingPath(eventId)}/promo-codes/${seg(codeId)}`;
/** Oldest first. */
export const promoCodes = (eventId: string) =>
  apiFetch<{ items: PromoCode[] }>(`${ticketingPath(eventId)}/promo-codes`).then((p) => p.items);
export const promoCodeReport = (eventId: string, q: ReportQuery) =>
  report<PromoCodeReport>(`${eventPath(eventId)}/reports/promo-codes`, { ...q });
export const createPromoCode = (eventId: string, body: unknown) =>
  apiFetch<PromoCode>(`${ticketingPath(eventId)}/promo-codes`, { method: "POST", body });
/** Replaces the rules: a limit, end date or ticket list that is left out goes away. */
export const replacePromoCode = (eventId: string, codeId: string, body: unknown) =>
  apiFetch<PromoCode>(promoPath(eventId, codeId), { method: "PUT", body });
export const switchPromoCode = (eventId: string, codeId: string, active: boolean) =>
  apiFetch<PromoCode>(promoPath(eventId, codeId), { method: "PATCH", body: { active } });
/** A code that was ever used is paused instead; `deleted` is false then. */
export const deletePromoCode = (eventId: string, codeId: string) =>
  apiFetch<{ deleted: boolean }>(promoPath(eventId, codeId), { method: "DELETE" });
export const ticketOrders = (eventId: string, query: { q?: string; page: number; size: number }) =>
  apiFetch<TicketOrderPage>(`${ticketingPath(eventId)}/order-desk`, { query });
export const refundRequests = (eventId: string) =>
  apiFetch<{ items: RefundRequest[] }>(`${ticketingPath(eventId)}/refund-requests`).then((r) => r.items);
export const ticketRefundReport = (eventId: string, q: ReportQuery) => report<TicketRefundReport>(`${eventPath(eventId)}/reports/refunds`, { ...q });
/** Gives the ticket prices back right away. */
export const refundTickets = (eventId: string, body: { orderId: string; ticketIds: string[]; reason: string }) =>
  apiFetch<{ items: { status: string }[] }>(`${ticketingPath(eventId)}/refunds`, {
    method: "POST", body: { ...body, orderId: seg(body.orderId), ticketIds: body.ticketIds.map(seg), refundType: "ORGANISER_INITIATED" },
  });
export const approveRefund = (refundId: string) => apiFetch<{ status: string }>(`/ticket-refunds/${seg(refundId)}/approve`, { method: "POST" });
export const rejectRefund = (refundId: string, note: string | null) =>
  apiFetch<{ status: string }>(`/ticket-refunds/${seg(refundId)}/reject`, { method: "POST", body: { note } });
export const ticketSummary = (eventId: string) => apiFetch<TicketSummary>(`${ticketingPath(eventId)}/summary`);
export const ticketSales = (eventId: string) => apiFetch<TicketSales>(`${ticketingPath(eventId)}/sales-breakdown`);
export const ticketGuests = (eventId: string, query: { q?: string; page: number; size: number }) =>
  apiFetch<GuestPage>(`${ticketingPath(eventId)}/guests`, { query });

// ---------------------------------------------------------------- directory

/** The profiles (at most 50) of one account, newest first. */
export const directoryProfiles = (businessAccountId: string | null) =>
  apiFetch<Page<DirectoryProfile>>("/me/businesses", { query: { businessAccountId, size: 50 } })
    .then((b) => b.items.filter((p) => p.businessAccountId === businessAccountId));
export const getProfile = (profileId: string) => apiFetch<ProfileDetail>(profilePath(profileId));
export const createProfile = (body: unknown) => apiFetch<DirectoryProfile>("/businesses", { method: "POST", body });
export const updateProfile = (profileId: string, body: unknown) =>
  apiFetch<DirectoryProfile>(profilePath(profileId), { method: "PATCH", body });
export const changeProfile = (profileId: string, change: "publish" | "unpublish") =>
  apiFetch<DirectoryProfile>(`${profilePath(profileId)}/${change}`, { method: "POST" });
/** Makes these all the photos of the profile. */
export const saveProfilePhotos = (profileId: string, body: unknown) =>
  apiFetch<unknown>(`${profilePath(profileId)}/media`, { method: "PUT", body });
/** Where a photo can be seen for a while; null when photos can't be reached. */
export const profilePhoto = (profileId: string, mediaId: string) =>
  orNone(apiFetch<{ downloadUrl: string }>(`${profilePath(profileId)}/media/${seg(mediaId)}/download-url`, { method: "POST" }));
export const createLocation = (profileId: string, body: unknown) =>
  apiFetch<BusinessLocation>(`${profilePath(profileId)}/locations`, { method: "POST", body });
export const updateLocation = (profileId: string, locationId: string, body: unknown) =>
  apiFetch<BusinessLocation>(`${profilePath(profileId)}/locations/${seg(locationId)}`, { method: "PATCH", body });
export const profileReviews = (profileId: string, query: { unanswered: boolean; cursor?: string; size: number }) =>
  apiFetch<Page<Review>>(`${profilePath(profileId)}/reviews`, { query });
export const profileRating = (profileId: string) => apiFetch<RatingSummary>(`${profilePath(profileId)}/rating`);
/** A blank reply takes it away. */
export const replyToReview = (profileId: string, reviewId: string, response: string) =>
  apiFetch<Review>(`${profilePath(profileId)}/reviews/${seg(reviewId)}/response`, { method: "PUT", body: { response } });
/** Kinds of business in a country, with those used everywhere. */
export const profileCategories = (countryId: string) =>
  apiFetch<{ items: { id: string; name: string }[] }>("/businesses/categories", { query: { countryId } }).then((c) => c.items);

// ---------------------------------------------------------------- ads

const campaignPath = (campaignId: string) => `/ads/campaigns/${seg(campaignId)}`;
/** Tells the backend to offer what can be paid on a website, and to bring the payer back to it. */
const WEB = { "X-Client-Platform": "WEB" };

/** The newest campaigns (at most 200) the signed-in person may manage, of every account. */
export const campaigns = () => apiFetch<{ items: CampaignView[] }>("/ads/campaigns").then((c) => c.items);
export const createCampaign = (body: unknown) => apiFetch<CampaignView>("/ads/campaigns", { method: "POST", body });
export const updateCampaign = (campaignId: string, body: unknown) =>
  apiFetch<CampaignView>(campaignPath(campaignId), { method: "PUT", body });
export const deleteCampaign = (campaignId: string) => apiFetch<unknown>(campaignPath(campaignId), { method: "DELETE" });
export const changeCampaign = (campaignId: string, change: "submit" | "withdraw" | "pause" | "resume" | "cancel") =>
  apiFetch<CampaignView>(`${campaignPath(campaignId)}/${change}`, { method: "POST" });
export const addCreative = (campaignId: string, body: unknown) =>
  apiFetch<unknown>(`${campaignPath(campaignId)}/creatives`, { method: "POST", body });
export const updateCreative = (creativeId: string, body: unknown) =>
  apiFetch<unknown>(`/ads/creatives/${seg(creativeId)}`, { method: "PUT", body });
export const campaignMetrics = (campaignId: string, query: { from: string; to: string }) =>
  apiFetch<{ items: AdMetricRow[] }>(`${campaignPath(campaignId)}/metrics`, { query }).then((m) => m.items);
export const adPricing = () => apiFetch<AdPricing>("/ads/pricing");
export const adPlacements = () => apiFetch<{ items: { code: string }[] }>("/ads/placements").then((p) => p.items.map((i) => i.code));
export const adButtons = () => apiFetch<{ items: { code: string; label: string }[] }>("/ads/call-to-actions").then((c) => c.items);

export const adFunding = (campaignId: string) => apiFetch<AdFunding>(`${campaignPath(campaignId)}/funding`, { headers: WEB });
export const startAdPayment = (campaignId: string, body: { amountMinor: number; providerKey: string; idempotencyKey: string }) =>
  apiFetch<AdCheckout>(`${campaignPath(campaignId)}/deposits`, { method: "POST", headers: WEB, body });
/** The signed-in person's latest 50 payments for ads. */
export const adDeposits = () => apiFetch<{ items: AdDeposit[] }>("/ads/deposits").then((d) => d.items);
/** Has the backend ask the payment provider whether it was paid. */
export const confirmPayment = (paymentId: string) =>
  apiFetch<{ status: string }>(`/me/billing/payments/${seg(paymentId)}/confirm`, { method: "POST" });

// ---------------------------------------------------------------- what an ad can show, and to whom

export const ownPosts = () => apiFetch<Page<OwnPost>>("/feed/mine", { query: { size: 50 } }).then((p) => p.items);
export const findCommunities = (search: string) =>
  apiFetch<{ items: Place[] }>("/taxonomy/communities", { query: { active: true, search, size: 20 } }).then((c) => c.items);
export const community = (communityId: string) => apiFetch<Place>(`/taxonomy/communities/${seg(communityId)}`);
export const countries = () => apiFetch<{ items: Place[] }>("/taxonomy/countries", { query: { active: true, size: 200 } }).then((c) => c.items);
export const country = (countryId: string) => apiFetch<Place>(`/taxonomy/countries/${seg(countryId)}`);

// ---------------------------------------------------------------- team

const teamPath = (businessAccountId: string) => `/business-accounts/${seg(businessAccountId)}`;

/** The signed-in person; null while they have no profile. */
export const myId = () => apiFetch<{ id: string }>("/me").then((me) => me.id, (e: unknown) => {
  if (isApiError(e) && e.status === 404) return null;
  throw e;
});
export const team = (businessAccountId: string) =>
  apiFetch<{ items: TeamMember[] }>(`${teamPath(businessAccountId)}/members`).then((r) => r.items);
export const invite = (businessAccountId: string, body: { username: string; role: string }) =>
  apiFetch<TeamMember>(`${teamPath(businessAccountId)}/invitations`, { method: "POST", body });
export const withdrawInvitation = (businessAccountId: string, userId: string) =>
  apiFetch<void>(`${teamPath(businessAccountId)}/invitations/${seg(userId)}`, { method: "DELETE" });
export const changeRole = (businessAccountId: string, userId: string, role: string) =>
  apiFetch<TeamMember>(`${teamPath(businessAccountId)}/members/${seg(userId)}`, { method: "PATCH", body: { role } });
export const removeMember = (businessAccountId: string, userId: string) =>
  apiFetch<void>(`${teamPath(businessAccountId)}/members/${seg(userId)}`, { method: "DELETE" });
export const makeOwner = (businessAccountId: string, newOwnerUserId: string) =>
  apiFetch<void>(`${teamPath(businessAccountId)}/transfer-ownership`, { method: "POST", body: { newOwnerUserId } });

// ---------------------------------------------------------------- money

export const shopMoneyReport = (shopId: string, q: ReportQuery) => report<ShopMoneyReport>(`${shopPath(shopId)}/reports/money`, { ...q });
export const shopEarnings = (shopId: string) => apiFetch<ShopEarnings>(`${shopPath(shopId)}/earnings`);
export const shopPayoutSettings = (shopId: string) => apiFetch<ShopPayoutSettings>(`${shopPath(shopId)}/payout-settings`);
/** Asks the payment company how the seller's account stands, which also brings `shopPayoutSettings` up to date. */
export const shopPaymentAccount = (shopId: string) => apiFetch<{ requirementsDue: string[] | null }>(`${shopPath(shopId)}/payment-account`);
/** The payment company's page where the seller is set up. It works once, for a few minutes. */
export const shopPaymentSetup = (shopId: string) =>
  apiFetch<{ url: string }>(`${shopPath(shopId)}/payment-account/onboarding-link`, { method: "POST", headers: WEB });
export const addShopPayoutAccount = (shopId: string, body: unknown) =>
  apiFetch<ShopPayoutSettings>(`${shopPath(shopId)}/payout-accounts`, { method: "POST", body });
export const preferShopPayoutAccount = (shopId: string, accountId: string) =>
  apiFetch<ShopPayoutSettings>(`${shopPath(shopId)}/payout-accounts/${seg(accountId)}/default`, { method: "POST" });
export const removeShopPayoutAccount = (shopId: string, accountId: string) =>
  apiFetch<ShopPayoutSettings>(`${shopPath(shopId)}/payout-accounts/${seg(accountId)}`, { method: "DELETE" });
export const eventMoney = (businessAccountId: string | null, query: { page: number; size: number }) =>
  apiFetch<{ items: EventMoney[]; total: number }>("/me/events/money", { query: { ...query, businessAccountId } });
export const eventMoneyReport = (businessAccountId: string | null, q: ReportQuery) =>
  report<EventMoneyReport>("/me/events/reports/money", { ...q, businessAccountId });
export const eventPayoutAccounts = (businessAccountId: string | null) =>
  apiFetch<{ items: EventPayoutAccount[] }>("/me/payout-accounts", { query: { businessAccountId } }).then((r) => r.items);
export const payoutFields = (countryId: string) =>
  apiFetch<{ items: PayoutFields[] }>("/payout-account-requirements", { query: { countryId } }).then((r) => r.items);
export const addEventPayoutAccount = (body: unknown) => apiFetch<EventPayoutAccount>("/me/payout-accounts", { method: "POST", body });
export const removeEventPayoutAccount = (accountId: string) => apiFetch<void>(`/me/payout-accounts/${seg(accountId)}`, { method: "DELETE" });
export const requestEventPayout = (body: { eventId: string; payoutAccountId: string; idempotencyKey: string }) =>
  apiFetch<unknown>("/organiser-payouts", { method: "POST", body: { ...body, eventId: seg(body.eventId), payoutAccountId: seg(body.payoutAccountId) } });
