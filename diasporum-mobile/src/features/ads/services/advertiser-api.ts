/**
 * Advertiser API — wraps AdvertiserAdsController (`/api/v1/ads`) plus the
 * reference lookups the campaign and creative editors need (taxonomy,
 * business accounts, billing currencies, the advertiser's own listings).
 * Validation lives on the backend; the client mirrors it only for UX.
 */

import type { ApiClient } from "@/core/api/api-client";
import type {
  BoostInput,
  BoostOptions,
  CallToActionView,
  CampaignInput,
  CampaignView,
  CreativeInput,
  CreativeView,
  DepositCheckoutView,
  DepositPaymentState,
  DepositProofRequest,
  DepositRequest,
  DepositView,
  FundingView,
  Items,
  LedgerEntryView,
  MetricRow,
  PickOption,
  PlacementView,
  PricingOfferView,
} from "../types/advertiser-types";

const AUTH = { authenticated: true } as const;
const BASE = "/api/v1/ads";
/** Ad deposits are billing payments: confirmation and transfer proofs use the billing rails. */
const PAYMENTS = "/api/v1/me/billing/payments";

const blank = (v: string | null | undefined) => (v && v.trim() ? v.trim() : undefined);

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
 * `AdsRepository.PROMOTABLE_SOURCE_TYPES`). Feed posts belong to a person, so only
 * personal campaigns can promote them.
 */
export const PROMOTABLE_SOURCES = [
  { type: "FEED_POST", label: "Feed post" },
  { type: "BUSINESS_PROFILE", label: "Business profile" },
  { type: "SHOP_PRODUCT", label: "Shop product" },
  { type: "EVENT", label: "Event" },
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
    /** The platform's pricing offer for the viewer's market — drives the editor. */
    pricing: () => client.get<PricingOfferView>(`${BASE}/pricing`, AUTH),

    // ---- boosting one of your own posts ----
    boostOptions: (postId: string) =>
      client.get<BoostOptions>(`${BASE}/boosts/options${query([["postId", postId]])}`, AUTH),
    boost: (input: BoostInput) => client.post<CampaignView>(`${BASE}/boosts`, input, AUTH),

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

    // ---- in-app funding ("Add funds") ----
    /** What the caller can pay for this campaign now, and with which methods. */
    funding: (campaignId: string) =>
      client.get<FundingView>(`${BASE}/campaigns/${id(campaignId)}/funding`, AUTH),
    /** Starts a deposit; funds reach the ledger only after server-side payment confirmation. */
    startDeposit: (campaignId: string, req: DepositRequest) =>
      client.post<DepositCheckoutView>(
        `${BASE}/campaigns/${id(campaignId)}/deposits`,
        { ...req, payerPhone: blank(req.payerPhone) },
        AUTH,
      ),
    deposits: () => client.get<Items<DepositView>>(`${BASE}/deposits`, AUTH),
    /** Back from a hosted checkout: the backend asks the provider whether it was paid. */
    confirmDepositPayment: (paymentId: string) =>
      client.post<DepositPaymentState>(`${PAYMENTS}/${id(paymentId)}/confirm`, {}, AUTH),
    submitDepositProof: (paymentId: string, req: DepositProofRequest) =>
      client.post<{ id: string; status: string }>(
        `${PAYMENTS}/${id(paymentId)}/proofs`,
        {
          proofReference: blank(req.proofReference),
          mediaObjectId: blank(req.mediaObjectId),
          notes: blank(req.notes),
        },
        AUTH,
      ),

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
      }
    },
  };
}

export type AdvertiserApi = ReturnType<typeof createAdvertiserApi>;
