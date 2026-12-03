/**
 * Advertiser API tests — endpoints/methods/payloads against
 * AdvertiserAdsController and the lookup endpoints. Mock client, no network.
 */

import { createAdvertiserApi } from "@/features/ads/services/advertiser-api";
import type { CampaignInput, CreativeInput } from "@/features/ads/types/advertiser-types";

jest.mock("@/core/config/env", () => ({
  appConfig: { apiBaseUrl: "http://localhost:8080" },
  getTokenEndpoint: jest.fn(),
  getEndSessionEndpoint: jest.fn(),
  getKeycloakIssuer: jest.fn(),
}));

const client = {
  get: jest.fn((..._args: unknown[]): Promise<unknown> => Promise.resolve({ items: [] })),
  post: jest.fn((..._args: unknown[]): Promise<unknown> => Promise.resolve({ id: "c1" })),
  put: jest.fn((..._args: unknown[]): Promise<unknown> => Promise.resolve({ id: "c1" })),
  patch: jest.fn(),
  delete: jest.fn((..._args: unknown[]): Promise<unknown> => Promise.resolve(undefined)),
};
const api = createAdvertiserApi(client as never);
const AUTH = expect.objectContaining({ authenticated: true });

beforeEach(() => jest.clearAllMocks());

const campaignInput = { name: "Spring" } as CampaignInput;
const creativeInput = { name: "Card" } as CreativeInput;

describe("advertiser campaigns", () => {
  it("lists, reads, creates, updates and deletes", async () => {
    await api.campaigns();
    expect(client.get).toHaveBeenLastCalledWith("/api/v1/ads/campaigns", AUTH);
    await api.campaigns("ACTIVE");
    expect(client.get).toHaveBeenLastCalledWith("/api/v1/ads/campaigns?status=ACTIVE", AUTH);
    await api.campaign("c 1");
    expect(client.get).toHaveBeenLastCalledWith("/api/v1/ads/campaigns/c%201", AUTH);
    await api.createCampaign(campaignInput);
    expect(client.post).toHaveBeenLastCalledWith("/api/v1/ads/campaigns", campaignInput, AUTH);
    await api.updateCampaign("c1", campaignInput);
    expect(client.put).toHaveBeenLastCalledWith("/api/v1/ads/campaigns/c1", campaignInput, AUTH);
    await api.deleteCampaign("c1");
    expect(client.delete).toHaveBeenLastCalledWith("/api/v1/ads/campaigns/c1", AUTH);
  });

  it.each(["submit", "withdraw", "pause", "resume", "cancel"] as const)(
    "posts the %s transition",
    async (action) => {
      await api.transition("c1", action);
      expect(client.post).toHaveBeenLastCalledWith(`/api/v1/ads/campaigns/c1/${action}`, {}, AUTH);
    },
  );

  it("passes the metrics range only when given", async () => {
    await api.metrics("c1");
    expect(client.get).toHaveBeenLastCalledWith("/api/v1/ads/campaigns/c1/metrics", AUTH);
    await api.metrics("c1", "2026-11-01", "2026-11-17");
    expect(client.get).toHaveBeenLastCalledWith(
      "/api/v1/ads/campaigns/c1/metrics?from=2026-11-01&to=2026-11-17",
      AUTH,
    );
    await api.ledger("c1");
    expect(client.get).toHaveBeenLastCalledWith("/api/v1/ads/campaigns/c1/ledger", AUTH);
  });

  it("adds, updates and archives creatives", async () => {
    await api.addCreative("c1", creativeInput);
    expect(client.post).toHaveBeenLastCalledWith("/api/v1/ads/campaigns/c1/creatives", creativeInput, AUTH);
    await api.updateCreative("cr1", creativeInput);
    expect(client.put).toHaveBeenLastCalledWith("/api/v1/ads/creatives/cr1", creativeInput, AUTH);
    await api.archiveCreative("cr1");
    expect(client.post).toHaveBeenLastCalledWith("/api/v1/ads/creatives/cr1/archive", {}, AUTH);
  });
});

describe("lookups", () => {
  it("offers only active business accounts where the user can run ads", async () => {
    client.get.mockResolvedValueOnce({
      items: [
        { id: "a1", accountName: "Owner Co", role: "OWNER", status: "ACTIVE" },
        { id: "a2", accountName: "Viewer Co", role: "VIEWER", status: "ACTIVE" },
        { id: "a3", accountName: "Closed Co", role: "OWNER", status: "CLOSED" },
        { id: "a4", accountName: "Lister", role: "LISTING_MANAGER", status: "ACTIVE" },
      ],
    });
    expect(await api.advertiserAccounts()).toEqual([
      { id: "a1", label: "Owner Co" },
      { id: "a4", label: "Lister" },
    ]);
    expect(client.get).toHaveBeenCalledWith("/api/v1/business-accounts", AUTH);
  });

  it("fetches the market pricing offer", async () => {
    const offer = {
      countryId: "gb",
      countryName: "United Kingdom",
      rates: [{ chargeModel: "CPM", rateMinor: 500, currencyCode: "GBP" }],
    };
    client.get.mockResolvedValueOnce(offer);
    expect(await api.pricing()).toEqual(offer);
    expect(client.get).toHaveBeenCalledWith("/api/v1/ads/pricing", AUTH);
  });

  it("searches active communities server-side", async () => {
    client.get.mockResolvedValueOnce({ items: [{ id: "k1", name: "Ethiopians in the UK" }] });
    expect(await api.communities("eth")).toEqual([{ id: "k1", label: "Ethiopians in the UK" }]);
    expect(client.get).toHaveBeenCalledWith(
      "/api/v1/taxonomy/communities?active=true&search=eth&size=100",
      AUTH,
    );
  });

  it("lists only listings owned by the campaign's advertiser", async () => {
    client.get.mockResolvedValueOnce({
      items: [
        { job: { id: "j1", title: "Mine", status: "PUBLISHED", businessAccountId: null } },
        { job: { id: "j2", title: "Business", status: "PUBLISHED", businessAccountId: "a1" } },
      ],
    });
    expect(await api.ownListings("JOB_LISTING", null)).toEqual([
      { id: "j1", label: "Mine", detail: "PUBLISHED" },
    ]);

    client.get.mockResolvedValueOnce({
      items: [{ property: { id: "p1", title: "Flat", status: "PUBLISHED", businessAccountId: "a1" } }],
    });
    expect(await api.ownListings("PROPERTY_LISTING", "a1")).toEqual([
      { id: "p1", label: "Flat", detail: "PUBLISHED" },
    ]);
    expect(client.get).toHaveBeenLastCalledWith(
      "/api/v1/me/properties?businessAccountId=a1&size=50",
      AUTH,
    );
  });

  it("lists organised events and service providers for the advertiser", async () => {
    client.get.mockResolvedValueOnce({
      items: [
        { event: { id: "e1", title: "Meetup", status: "PUBLISHED", businessAccountId: null } },
        { event: { id: "e2", title: "Gone", status: "DELETED", businessAccountId: null } },
        { event: { id: "e3", title: "Biz", status: "PUBLISHED", businessAccountId: "a1" } },
      ],
    });
    expect(await api.ownListings("EVENT", null)).toEqual([
      { id: "e1", label: "Meetup", detail: "PUBLISHED" },
    ]);
    expect(client.get).toHaveBeenLastCalledWith(
      "/api/v1/me/events?role=organized&size=50",
      AUTH,
    );

    client.get.mockResolvedValueOnce({
      items: [
        { id: "s1", displayName: "Cleaner", status: "ACTIVE", businessAccountId: "a1" },
        { id: "s2", displayName: "Mine", status: "ACTIVE", businessAccountId: null },
      ],
    });
    expect(await api.ownListings("SERVICE_LISTING", "a1")).toEqual([
      { id: "s1", label: "Cleaner", detail: "ACTIVE" },
    ]);
    expect(client.get).toHaveBeenLastCalledWith("/api/v1/service/providers/mine?size=50", AUTH);
  });

  it("lists products from the shops matching the campaign's seller type", async () => {
    client.get
      .mockResolvedValueOnce([
        { id: "shop1", name: "Mine", sellerType: "INDIVIDUAL" },
        { id: "shop2", name: "Biz", sellerType: "BUSINESS" },
      ])
      .mockResolvedValueOnce({ items: [{ id: "p1", name: "Injera pan", status: "ACTIVE" }] });
    expect(await api.ownListings("SHOP_PRODUCT", null)).toEqual([
      { id: "p1", label: "Injera pan", detail: "ACTIVE" },
    ]);
    expect(client.get).toHaveBeenCalledWith("/api/v1/shop/seller/shops", AUTH);
    expect(client.get).toHaveBeenLastCalledWith(
      "/api/v1/shop/seller/shops/shop1/products?size=50",
      AUTH,
    );
    expect(client.get).toHaveBeenCalledTimes(2);
  });

  it("lists spare-bag trips and requests for personal campaigns only", async () => {
    client.get.mockResolvedValueOnce({
      items: [
        {
          journey: {
            id: "j1", fromCity: "London", toCity: "Addis Ababa",
            travelDate: "2026-12-01", status: "PUBLISHED",
          },
        },
      ],
    });
    expect(await api.ownListings("SPARE_BAG_TRAVELLER_JOURNEY", null)).toEqual([
      { id: "j1", label: "London → Addis Ababa", detail: "2026-12-01 · PUBLISHED" },
    ]);
    expect(client.get).toHaveBeenLastCalledWith("/api/v1/spare-bag/v2/me/journeys?size=50", AUTH);

    client.get.mockResolvedValueOnce({
      items: [{ request: { id: "r1", fromCity: null, toCity: null, status: "DRAFT" } }],
    });
    expect(await api.ownListings("SPARE_BAG_SENDER_REQUEST", null)).toEqual([
      { id: "r1", label: "Sender request", detail: "DRAFT" },
    ]);
    expect(client.get).toHaveBeenLastCalledWith(
      "/api/v1/spare-bag/v2/me/sender-requests?size=50",
      AUTH,
    );

    client.get.mockClear();
    expect(await api.ownListings("SPARE_BAG_SENDER_REQUEST", "a1")).toEqual([]);
    expect(client.get).not.toHaveBeenCalled();
  });
});
