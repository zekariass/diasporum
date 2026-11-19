import { ApiError } from "@/core/api/api-error";
import { createServiceMarketplaceApi } from "@/features/services/services/service-marketplace-api";
import type { LeadQuote } from "@/features/services/types/service-marketplace-types";
import {
  balanceAfterPurchase,
  creditBalanceLabel,
  formatContactAddress,
  formatLeadPrice,
  leadPurchaseError,
  leadPurchaseState,
  leadReasonMessage,
} from "@/features/services/utils/lead-purchase";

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
    availableCredits: 3,
    remainingIncludedLeads: null,
    billedToBusiness: false,
    ...overrides,
  };
}

describe("leadPurchaseState", () => {
  it("follows the server quote, never local arithmetic", () => {
    expect(leadPurchaseState(quote())).toBe("paid");
    expect(leadPurchaseState(quote({ free: true, price: 0, creditSource: null }))).toBe("free");
    expect(
      leadPurchaseState(quote({ purchased: true, canPurchase: false, reason: "ALREADY_PURCHASED" })),
    ).toBe("purchased");
    expect(
      leadPurchaseState(quote({ canPurchase: false, reason: "INSUFFICIENT_LEAD_CREDITS", availableCredits: 0 })),
    ).toBe("insufficient");
    expect(leadPurchaseState(quote({ canPurchase: false, reason: "LEAD_ACCESS_REVOKED" }))).toBe("revoked");
    expect(leadPurchaseState(quote({ canPurchase: false, reason: "REQUEST_NOT_OPEN" }))).toBe("unavailable");
    // Even with credits left, a server refusal wins.
    expect(
      leadPurchaseState(quote({ canPurchase: false, reason: "PROVIDER_OUT_OF_SERVICE_AREA", availableCredits: 9 })),
    ).toBe("unavailable");
  });
});

describe("lead price and balance labels", () => {
  it("formats prices and the free case", () => {
    expect(formatLeadPrice(0, "EUR")).toBe("Free");
    expect(formatLeadPrice(12.5, "EUR")).toMatch(/12[.,]50/);
    expect(formatLeadPrice(5, "NOPE")).toMatch(/5/);
  });

  it("describes credit and plan balances", () => {
    expect(creditBalanceLabel(quote({ availableCredits: 1 }))).toBe("1 lead credit available");
    expect(creditBalanceLabel(quote({ availableCredits: 3 }))).toBe("3 lead credits available");
    expect(creditBalanceLabel(quote({ availableCredits: null }))).toBe("Unlimited lead credits");
    expect(
      creditBalanceLabel(quote({ creditSource: "PLAN_ENTITLEMENT", availableCredits: null, remainingIncludedLeads: 2 })),
    ).toBe("2 leads left on your plan");
    expect(creditBalanceLabel(quote({ free: true }))).toBeNull();
    expect(creditBalanceLabel(quote({ purchased: true }))).toBeNull();
    expect(balanceAfterPurchase(quote({ availableCredits: 3 }))).toBe("2 lead credits");
    expect(balanceAfterPurchase(quote({ availableCredits: null }))).toBeNull();
  });
});

describe("leadPurchaseError", () => {
  it("flags insufficient credits from the backend code", () => {
    const error = new ApiError({
      code: "UNKNOWN",
      httpStatus: 402,
      backendCode: "INSUFFICIENT_LEAD_CREDITS",
    });
    expect(leadPurchaseError(error)).toEqual({
      message: leadReasonMessage("INSUFFICIENT_LEAD_CREDITS"),
      insufficientCredits: true,
    });
  });

  it("maps known conflicts and reassures on network failure", () => {
    expect(
      leadPurchaseError(new ApiError({ code: "UNKNOWN", httpStatus: 409, backendCode: "REQUEST_NOT_OPEN" })).message,
    ).toMatch(/no longer accepting/);
    expect(leadPurchaseError(new ApiError({ code: "NETWORK_ERROR" })).message).toMatch(/not charged/);
    expect(leadPurchaseError(new Error("boom")).message).toMatch(/not charged/);
    expect(leadReasonMessage("SOMETHING_NEW")).toMatch(/can't be unlocked/);
  });
});

describe("formatContactAddress", () => {
  it("prefers the formatted address and otherwise joins parts", () => {
    const base = {
      id: "a",
      addressLine1: "Main St 1",
      addressLine2: null,
      city: "Berlin",
      region: null,
      postalCode: "10115",
      formattedAddress: null,
      latitude: null,
      longitude: null,
    };
    expect(formatContactAddress(base)).toBe("Main St 1, Berlin, 10115");
    expect(formatContactAddress({ ...base, formattedAddress: "Main St 1, 10115 Berlin" })).toBe(
      "Main St 1, 10115 Berlin",
    );
  });
});

describe("lead endpoints", () => {
  const client = {
    get: jest.fn(() => Promise.resolve({})),
    post: jest.fn(() => Promise.resolve({})),
    put: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  };
  const api = createServiceMarketplaceApi(client as never);
  const auth = { authenticated: true };

  it("requests the server quote and the purchased-lead history", async () => {
    await api.leadQuote("request-1", "provider 1");
    await api.purchasedLeads(undefined, "next/1", 10);
    await api.purchasedLeads("provider-1");
    expect(client.get).toHaveBeenCalledWith(
      "/api/v1/service/requests/request-1/lead-access/quote?serviceProviderId=provider%201",
      auth,
    );
    expect(client.get).toHaveBeenCalledWith(
      "/api/v1/service/lead-access/me?cursor=next%2F1&size=10",
      auth,
    );
    expect(client.get).toHaveBeenCalledWith(
      "/api/v1/service/lead-access/me?serviceProviderId=provider-1&size=20",
      auth,
    );
  });

  it("never sends a price with a purchase", async () => {
    await api.accessLead("request-1", "provider-1", true, true);
    const body = (client.post.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["enableChat", "serviceProviderId", "unlockContactDetails"]);
  });
});
