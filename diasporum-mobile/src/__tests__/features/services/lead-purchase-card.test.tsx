import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import { LeadPurchaseCard } from "@/features/services/components/lead-purchase-card";
import type {
  LeadAccess,
  LeadQuote,
  ServiceProvider,
} from "@/features/services/types/service-marketplace-types";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => {
  const { useEffect } = jest.requireActual<typeof import("react")>("react");
  return {
    useRouter: () => mockRouter,
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: null }),
}));

const QUOTE_URL = "/api/v1/service/requests/request-1/lead-access/quote?serviceProviderId=provider-1";
const LEAD_URL = "/api/v1/service/requests/request-1/lead-access?serviceProviderId=provider-1";

const provider = {
  id: "provider-1",
  ownerUserId: "provider-user-1",
  businessAccountId: null,
  displayName: "Fixit",
  description: null,
  baseLatitude: null,
  baseLongitude: null,
  radiusKm: null,
  status: "ACTIVE",
  verificationStatus: "UNVERIFIED",
  onboardingStatus: "APPROVED",
  onboardingSubmittedAt: null,
  onboardingReviewedAt: null,
  onboardingReviewedByUserId: null,
  onboardingRejectionReason: null,
  categories: [],
  distanceMeters: null,
  canManage: true,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
} as unknown as ServiceProvider;

function quote(overrides: Partial<LeadQuote> = {}): LeadQuote {
  return {
    serviceRequestId: "request-1",
    serviceProviderId: "provider-1",
    price: 12.5,
    currency: "EUR",
    free: false,
    purchased: false,
    leadAccessId: null,
    chatEnabled: false,
    contactDetailsUnlocked: false,
    canPurchase: true,
    reason: "OK",
    creditSource: "CREDIT_GRANT",
    availableCredits: 2,
    remainingIncludedLeads: null,
    billedToBusiness: false,
    ...overrides,
  };
}

const lead: LeadAccess = {
  id: "lead-1",
  serviceRequestId: "request-1",
  serviceProviderId: "provider-1",
  chatEnabled: true,
  contactDetailsUnlocked: true,
  status: "ACTIVE",
  grantedByUserId: "provider-user-1",
  billingUsageRecordId: "usage-1",
  leadPrice: 12.5,
  leadCurrency: "EUR",
  accessedAt: "2026-11-18T10:00:00Z",
  contactAddress: {
    id: "address-1",
    addressLine1: "Exact Street 7",
    addressLine2: null,
    city: "Berlin",
    region: null,
    postalCode: "10115",
    formattedAddress: null,
    latitude: null,
    longitude: null,
  },
};

function renderCard(p: ServiceProvider = provider) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <LeadPurchaseCard
        requestId="request-1"
        customerUserId="customer-1"
        customerDisplayName="Abebe"
        provider={p}
      />
    </SafeAreaProvider>,
  );
}

beforeEach(() => jest.clearAllMocks());

describe("LeadPurchaseCard", () => {
  it("confirms a paid purchase, then shows contact details from the server", async () => {
    let purchased = false;
    mockClient.get.mockImplementation((url: string) => {
      if (url === QUOTE_URL)
        return Promise.resolve(
          purchased
            ? quote({ purchased: true, canPurchase: false, reason: "ALREADY_PURCHASED", leadAccessId: "lead-1" })
            : quote(),
        );
      if (url === LEAD_URL) return Promise.resolve(lead);
      return Promise.reject(new Error(`Unexpected ${url}`));
    });
    mockClient.post.mockImplementation(() => {
      purchased = true;
      return Promise.resolve(lead);
    });
    await renderCard();

    expect(await screen.findByText("2 lead credits available")).toBeTruthy();
    expect(screen.queryByText(/Exact Street 7/)).toBeNull();
    await fireEvent.press(screen.getByText(/^Unlock for /));
    expect(mockClient.post).not.toHaveBeenCalled();
    expect(screen.getByText("1 lead credit")).toBeTruthy();

    await fireEvent.press(screen.getByText(/^Pay .* and unlock$/));
    expect(mockClient.post).toHaveBeenCalledTimes(1);
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/service/requests/request-1/lead-access",
      { serviceProviderId: "provider-1", enableChat: true, unlockContactDetails: true },
      { authenticated: true },
    );
    expect(await screen.findByText("Exact Street 7, Berlin, 10115")).toBeTruthy();
    expect(screen.getByText(/Purchase complete/)).toBeTruthy();
    expect(screen.getByText("Message customer")).toBeTruthy();
  });

  it("offers credits instead of a purchase when the balance is empty", async () => {
    mockClient.get.mockResolvedValue(
      quote({ canPurchase: false, reason: "INSUFFICIENT_LEAD_CREDITS", availableCredits: null, creditSource: "NONE" }),
    );
    await renderCard();

    await fireEvent.press(await screen.findByText("Get lead credits"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/billing/plans");
    expect(screen.queryByText(/^Unlock for /)).toBeNull();
    expect(mockClient.post).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("I've added credits — check again"));
    await waitFor(() => expect(mockClient.get).toHaveBeenCalledTimes(2));
  });

  it("tells business providers who must add credits", async () => {
    mockClient.get.mockResolvedValue(
      quote({ canPurchase: false, reason: "INSUFFICIENT_LEAD_CREDITS", billedToBusiness: true }),
    );
    await renderCard({ ...provider, ownerUserId: null, businessAccountId: "business-1" } as ServiceProvider);
    expect(await screen.findByText(/billed to its business account/)).toBeTruthy();
    expect(screen.queryByText("Get lead credits")).toBeNull();
  });

  it("unlocks free leads directly without a payment step", async () => {
    mockClient.get.mockResolvedValue(quote({ price: 0, free: true, creditSource: null, availableCredits: null }));
    mockClient.post.mockResolvedValue(lead);
    await renderCard();
    await fireEvent.press(await screen.findByText("Unlock lead for free"));
    expect(mockClient.post).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/^Pay /)).toBeNull();
  });

  it("keeps contact details hidden when the purchase is refused", async () => {
    mockClient.get.mockResolvedValue(quote());
    mockClient.post.mockRejectedValue(
      new ApiError({ code: "UNKNOWN", httpStatus: 402, backendCode: "INSUFFICIENT_LEAD_CREDITS" }),
    );
    await renderCard();
    await fireEvent.press(await screen.findByText(/^Unlock for /));
    await fireEvent.press(screen.getByText(/^Pay .* and unlock$/));
    expect(await screen.findByText(/don't have any lead credits left/)).toBeTruthy();
    expect(screen.queryByText(/Exact Street 7/)).toBeNull();
    expect(mockClient.get).toHaveBeenCalledWith(QUOTE_URL, { authenticated: true });
  });
});
