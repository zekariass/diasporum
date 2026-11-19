/**
 * Advertiser API — wraps AdvertiserAdsController (`/api/v1/ads`) plus the
 * reference lookups the campaign and creative editors need (taxonomy,
 * business accounts, billing currencies, the advertiser's own listings).
 * Validation lives on the backend; the client mirrors it only for UX.
 */

import type { ApiClient } from "@/core/api/api-client";
import type {
  CallToActionView,
  CampaignInput,
  CampaignView,
  CreativeInput,
  CreativeView,
  Items,
  LedgerEntryView,
  MetricRow,
  PickOption,
  PlacementView,
} from "../types/advertiser-types";

const AUTH = { authenticated: true } as const;
const BASE = "/api/v1/ads";

const id = (value: string) => encodeURIComponent(value);

function query(params: [string, string | number | null | undefined][]): string {
  const q = new URLSearchParams();
  for (const [key, value] of params) {
    if (value !== undefined && value !== null && value !== "") q.set(key, String(value));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

/**
 * Listing types an advertiser can promote (backend
 * `AdsRepository.PROMOTABLE_SOURCE_TYPES`). Feed and spare-bag posts belong to a
 * person, so only personal campaigns can promote them.
 */
export const PROMOTABLE_SOURCES = [
  { type: "FEED_POST", label: "Feed post" },
  { type: "PROPERTY_LISTING", label: "Property" },
  { type: "VEHICLE_LISTING", label: "Vehicle" },
  { type: "JOB_LISTING", label: "Job" },
  { type: "BUSINESS_PROFILE", label: "Business profile" },
  { type: "SHOP_PRODUCT", label: "Shop product" },
  { type: "SERVICE_LISTING", label: "Service provider" },
  { type: "EVENT", label: "Event" },
  { type: "SPARE_BAG_TRAVELLER_JOURNEY", label: "Spare bag trip" },
  { type: "SPARE_BAG_SENDER_REQUEST", label: "Spare bag request" },
] as const;
export type PromotableSourceType = (typeof PROMOTABLE_SOURCES)[number]["type"];

interface AdvertiserAccount {
  id: string;
  accountName: string;
  role: string;
  status: string;
}

/** Business roles that may run ads for an account (backend `AdAccess.MANAGER_ROLES`). */
export const AD_MANAGER_ROLES = ["OWNER", "ADMINISTRATOR", "EDITOR", "LISTING_MANAGER"];

function routeLabel(from: string | null, to: string | null, fallback: string): string {
  return from && to ? `${from} → ${to}` : from || to || fallback;
}

export function createAdvertiserApi(client: ApiClient) {
  return {
    // ---- reference data ----
    placements: () => client.get<Items<PlacementView>>(`${BASE}/placements`, AUTH),
    callToActions: () =>
      client.get<Items<CallToActionView>>(`${BASE}/call-to-actions`, AUTH),

    // ---- campaigns ----
    campaigns: (status?: string) =>
      client.get<Items<CampaignView>>(`${BASE}/campaigns${query([["status", status]])}`, AUTH),
    campaign: (campaignId: string) =>
      client.get<CampaignView>(`${BASE}/campaigns/${id(campaignId)}`, AUTH),
    createCampaign: (input: CampaignInput) =>
      client.post<CampaignView>(`${BASE}/campaigns`, input, AUTH),
    updateCampaign: (campaignId: string, input: CampaignInput) =>
      client.put<CampaignView>(`${BASE}/campaigns/${id(campaignId)}`, input, AUTH),
    deleteCampaign: (campaignId: string) =>
      client.delete<void>(`${BASE}/campaigns/${id(campaignId)}`, AUTH),
    transition: (
      campaignId: string,
      action: "submit" | "withdraw" | "pause" | "resume" | "cancel",
    ) => client.post<CampaignView>(`${BASE}/campaigns/${id(campaignId)}/${action}`, {}, AUTH),
    metrics: (campaignId: string, from?: string, to?: string) =>
      client.get<Items<MetricRow>>(
        `${BASE}/campaigns/${id(campaignId)}/metrics${query([
          ["from", from],
          ["to", to],
        ])}`,
        AUTH,
      ),
    ledger: (campaignId: string) =>
      client.get<Items<LedgerEntryView>>(`${BASE}/campaigns/${id(campaignId)}/ledger`, AUTH),

    // ---- creatives ----
    addCreative: (campaignId: string, input: CreativeInput) =>
      client.post<CreativeView>(`${BASE}/campaigns/${id(campaignId)}/creatives`, input, AUTH),
    updateCreative: (creativeId: string, input: CreativeInput) =>
      client.put<CreativeView>(`${BASE}/creatives/${id(creativeId)}`, input, AUTH),
    archiveCreative: (creativeId: string) =>
      client.post<void>(`${BASE}/creatives/${id(creativeId)}/archive`, {}, AUTH),

    // ---- lookups for the editors ----
    /** Business accounts the viewer may advertise for. */
    async advertiserAccounts(): Promise<PickOption[]> {
      const res = await client.get<Items<AdvertiserAccount>>("/api/v1/business-accounts", AUTH);
      return res.items
        .filter((a) => a.status === "ACTIVE" && AD_MANAGER_ROLES.includes(a.role))
        .map((a) => ({ id: a.id, label: a.accountName }));
    },

    /** Currencies the viewer's billing country accepts, default first. */
    async currencies(): Promise<string[]> {
      const res = await client.get<{ defaultCurrency: string; supportedCurrencies: string[] }>(
        "/api/v1/me/billing/options",
        AUTH,
      );
      const all = [res.defaultCurrency, ...(res.supportedCurrencies ?? [])].filter(Boolean);
      return Array.from(new Set(all));
    },

    async communities(search?: string): Promise<PickOption[]> {
      const res = await client.get<Items<{ id: string; name: string }>>(
        `/api/v1/taxonomy/communities${query([
          ["active", "true"],
          ["search", search],
          ["size", 100],
        ])}`,
        AUTH,
      );
      return res.items.map((c) => ({ id: c.id, label: c.name }));
    },

    async community(communityId: string): Promise<PickOption> {
      const c = await client.get<{ id: string; name: string }>(
        `/api/v1/taxonomy/communities/${id(communityId)}`,
        AUTH,
      );
      return { id: c.id, label: c.name };
    },

    async countries(): Promise<PickOption[]> {
      const res = await client.get<Items<{ id: string; name: string; flagEmoji: string | null }>>(
        `/api/v1/taxonomy/countries${query([
          ["active", "true"],
          ["size", 200],
        ])}`,
        AUTH,
      );
      return res.items.map((c) => ({
        id: c.id,
        label: c.flagEmoji ? `${c.flagEmoji} ${c.name}` : c.name,
      }));
    },

    async interests(): Promise<PickOption[]> {
      const res = await client.get<
        Items<{ id: string; displayName: string; categoryKey: string | null }>
      >(`/api/v1/taxonomy/interests${query([["active", "true"], ["size", 200]])}`, AUTH);
      return res.items.map((i) => ({
        id: i.id,
        label: i.displayName,
        detail: i.categoryKey,
      }));
    },

    /**
     * The advertiser's own listings of one promotable type. Personal campaigns
     * list personal listings; business campaigns list that account's listings.
     */
    async ownListings(
      type: PromotableSourceType,
      businessAccountId: string | null,
    ): Promise<PickOption[]> {
      const account = businessAccountId ?? undefined;
      const mine = (item: { businessAccountId: string | null }) =>
        (item.businessAccountId ?? null) === (businessAccountId ?? null);
      switch (type) {
        case "FEED_POST": {
          // Posts belong to a person — /feed/mine returns the caller's own
          // published posts only (backend filters drafts/deleted server-side).
          if (businessAccountId) return [];
          const res = await client.get<
            import("@/features/feed/types/feed-types").MinePage
          >(`/api/v1/feed/mine${query([["size", 50]])}`, AUTH);
          return res.items.map((p) => ({
            id: p.sourceId,
            label:
              p.title?.trim() ||
              (p.body ?? "").split("\n").find((l) => l.trim())?.slice(0, 80)?.trim() ||
              "Post",
            detail: p.contentType !== "GENERAL" ? p.contentType : null,
          }));
        }
        case "PROPERTY_LISTING": {
          const res = await client.get<
            Items<{ property: { id: string; title: string; status: string; businessAccountId: string | null } }>
          >(`/api/v1/me/properties${query([["businessAccountId", account], ["size", 50]])}`, AUTH);
          return res.items
            .map((i) => i.property)
            .filter(mine)
            .map((p) => ({ id: p.id, label: p.title, detail: p.status }));
        }
        case "VEHICLE_LISTING": {
          const res = await client.get<
            Items<{ listing: { id: string; title: string; status: string; businessAccountId: string | null } }>
          >(`/api/v1/me/vehicles${query([["businessAccountId", account], ["size", 50]])}`, AUTH);
          return res.items
            .map((i) => i.listing)
            .filter(mine)
            .map((v) => ({ id: v.id, label: v.title, detail: v.status }));
        }
        case "JOB_LISTING": {
          const res = await client.get<
            Items<{ job: { id: string; title: string; status: string; businessAccountId: string | null } }>
          >(`/api/v1/me/jobs${query([["size", 50]])}`, AUTH);
          return res.items
            .map((i) => i.job)
            .filter(mine)
            .map((j) => ({ id: j.id, label: j.title, detail: j.status }));
        }
        case "BUSINESS_PROFILE": {
          const res = await client.get<
            Items<{ id: string; name: string; status: string; businessAccountId: string | null }>
          >(
            `/api/v1/me/businesses${query([["businessAccountId", account], ["size", 50]])}`,
            AUTH,
          );
          return res.items
            .filter(mine)
            .map((b) => ({ id: b.id, label: b.name, detail: b.status }));
        }
        case "EVENT": {
          const res = await client.get<
            Items<{ event: { id: string; title: string; status: string; businessAccountId: string | null } }>
          >(`/api/v1/me/events${query([["role", "organized"], ["size", 50]])}`, AUTH);
          return res.items
            .map((i) => i.event)
            .filter((e) => mine(e) && e.status !== "DELETED")
            .map((e) => ({ id: e.id, label: e.title, detail: e.status }));
        }
        case "SERVICE_LISTING": {
          const res = await client.get<
            Items<{ id: string; displayName: string; status: string; businessAccountId: string | null }>
          >(`/api/v1/service/providers/mine${query([["size", 50]])}`, AUTH);
          return res.items
            .filter(mine)
            .map((p) => ({ id: p.id, label: p.displayName, detail: p.status }));
        }
        case "SHOP_PRODUCT": {
          // Shops carry no business account id; the seller type separates
          // personal and business shops, and the backend re-checks ownership.
          const shops = await client.get<{ id: string; name: string; sellerType: string }[]>(
            "/api/v1/shop/seller/shops",
            AUTH,
          );
          const wanted = businessAccountId ? "BUSINESS" : "INDIVIDUAL";
          const own = shops.filter((s) => s.sellerType === wanted);
          const pages = await Promise.all(
            own.map((shop) =>
              client
                .get<Items<{ id: string; name: string; status: string }>>(
                  `/api/v1/shop/seller/shops/${id(shop.id)}/products${query([["size", 50]])}`,
                  AUTH,
                )
                .then((res) =>
                  res.items.map((p) => ({
                    id: p.id,
                    label: p.name,
                    detail: own.length > 1 ? `${shop.name} · ${p.status}` : p.status,
                  })),
                ),
            ),
          );
          return pages.flat();
        }
        case "SPARE_BAG_TRAVELLER_JOURNEY": {
          if (businessAccountId) return [];
          const res = await client.get<
            Items<{
              journey: {
                id: string;
                fromCity: string | null;
                toCity: string | null;
                travelDate: string | null;
                status: string;
              };
            }>
          >(`/api/v1/spare-bag/v2/me/journeys${query([["size", 50]])}`, AUTH);
          return res.items.map(({ journey: j }) => ({
            id: j.id,
            label: routeLabel(j.fromCity, j.toCity, "Trip"),
            detail: [j.travelDate, j.status].filter(Boolean).join(" · "),
          }));
        }
        case "SPARE_BAG_SENDER_REQUEST": {
          if (businessAccountId) return [];
          const res = await client.get<
            Items<{ request: { id: string; fromCity: string | null; toCity: string | null; status: string } }>
          >(`/api/v1/spare-bag/v2/me/sender-requests${query([["size", 50]])}`, AUTH);
          return res.items.map(({ request: r }) => ({
            id: r.id,
            label: routeLabel(r.fromCity, r.toCity, "Sender request"),
            detail: r.status,
          }));
        }
      }
    },
  };
}

export type AdvertiserApi = ReturnType<typeof createAdvertiserApi>;
