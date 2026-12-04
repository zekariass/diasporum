/**
 * Ads API service tests — endpoints, methods and payloads against
 * AdDeliveryController. Mock apiClient, no network.
 */

import { createAdsApi, deliveryRef } from "@/features/ads/services/ads-api";
import type { AdSlot } from "@/features/ads/types/ads-types";

jest.mock("@/core/config/env", () => ({
  appConfig: { apiBaseUrl: "http://localhost:8080" },
  getTokenEndpoint: jest.fn(),
  getEndSessionEndpoint: jest.fn(),
  getKeycloakIssuer: jest.fn(),
}));

const client = {
  get: jest.fn(() => Promise.resolve({ items: [] })),
  post: jest.fn(() => Promise.resolve({ counted: true })),
  put: jest.fn(() => Promise.resolve({ interestTargeting: true })),
  patch: jest.fn(),
  delete: jest.fn(),
};

const api = createAdsApi(client as never);
const AUTH = expect.objectContaining({ authenticated: true });

const slot: AdSlot = {
  serveToken: "tok-1",
  campaignId: "camp-1",
  creativeId: "cr-1",
  placementCode: "FEED_NATIVE",
  communityId: "com-1",
  format: "NATIVE_CARD",
  advertiserName: "Addis Bakery",
  headline: "Fresh injera",
  primaryText: null,
  description: null,
  callToActionCode: null,
  callToActionLabel: null,
  callToActionUrl: null,
  sourceType: null,
  sourceId: null,
  assets: [],
  attributes: {},
  engagementPostId: null,
};

beforeEach(() => jest.clearAllMocks());

describe("adsApi", () => {
  it("serve requests a placement for the browsing community", async () => {
    await api.serve("FEED_NATIVE", "com-1", 3);
    expect(client.get).toHaveBeenCalledWith(
      "/api/v1/ads/serve?placement=FEED_NATIVE&limit=3&communityId=com-1",
      AUTH,
    );
  });

  it("serve omits communityId when absent (backend uses the active community)", async () => {
    await api.serve("EVENTS_NATIVE");
    expect(client.get).toHaveBeenCalledWith(
      "/api/v1/ads/serve?placement=EVENTS_NATIVE&limit=1",
      AUTH,
    );
  });

  it("recordImpression posts only the delivery reference, with the serve token", async () => {
    await api.recordImpression(slot);
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/ads/impressions",
      {
        serveToken: "tok-1",
        campaignId: "camp-1",
        creativeId: "cr-1",
        placementCode: "FEED_NATIVE",
        communityId: "com-1",
      },
      AUTH,
    );
  });

  it("recordClick posts the delivery reference to /clicks", async () => {
    await api.recordClick(slot);
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/ads/clicks",
      deliveryRef(slot),
      AUTH,
    );
  });

  it("reads and writes ad preferences", async () => {
    await api.preferences();
    expect(client.get).toHaveBeenCalledWith("/api/v1/me/ad-preferences", AUTH);
    await api.setPreferences({ interestTargeting: true });
    expect(client.put).toHaveBeenCalledWith(
      "/api/v1/me/ad-preferences",
      { interestTargeting: true },
      AUTH,
    );
  });
});
