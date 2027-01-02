import "server-only";
import { apiFetch, type ApiRequest } from "@/lib/api/server";
import { isApiError } from "@/lib/api/types";
import type { CampaignView } from "@/lib/ads/types";
import { seg } from "./access";
import type {
  AdCheckout, AdDailyReport, AdDeposit, AdFunding, AdMetricRow, AdPricing, AttributeDefinition, BusinessLocation, Category, DirectoryDailyReport,
  DirectoryProfile, EventCategory, EventDailyReport, EventDetail, GuestPage, InventoryRow, ManagedEventPage, Market,
  MyCommunity, OwnPost, Page, ParticipantPage, Place, ProductCounts, ProfileDetail, RatingSummary, Review, SellerOrderDetail,
  SellerOrderSummary, SellerProduct, SellerProductRow, Shipment, ShopDailyReport, ShopDashboard, ShopProductReport,
  SingleEventReport, TicketSales, TeamMember, TicketSettings, TicketSummary, TicketType,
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
export const eventCover = (eventId: string) => orNone(apiFetch<{ downloadUrl: string }>(`${eventPath(eventId)}/cover/download-url`));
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
