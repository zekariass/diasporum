import { createShopApi } from "@/features/shop/services/shop-api";

const client = {
  get: jest.fn(() => Promise.resolve({})),
  post: jest.fn(() => Promise.resolve({})),
  put: jest.fn(() => Promise.resolve({})),
  patch: jest.fn(() => Promise.resolve({})),
  delete: jest.fn(() => Promise.resolve({})),
};
const api = createShopApi(client as never);
const auth = { authenticated: true };

beforeEach(() => jest.clearAllMocks());

describe("shop api — new endpoints", () => {
  it("confirms delivery for a seller order with an empty body", async () => {
    await api.confirmDelivery("so-1");
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/shop/me/seller-orders/so-1/confirm-delivery", {}, auth);
  });

  it("cancels the unshipped part of a seller order with no body, and cancels a label-less shipment", async () => {
    await api.cancelUnshipped("so-1");
    expect(client.post).toHaveBeenCalledWith("/api/v1/shop/me/seller-orders/so-1/cancel", {}, auth);
    await api.cancelShipment("shop-1", "so-1", "sh-1");
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/shop/seller/shops/shop-1/orders/so-1/shipments/sh-1/cancel", {}, auth);
  });

  it("pages the buyer's returns with cursor and size", async () => {
    await api.myReturns();
    expect(client.get).toHaveBeenCalledWith("/api/v1/shop/me/returns", auth);
    await api.myReturns("c 1", 10);
    expect(client.get).toHaveBeenCalledWith("/api/v1/shop/me/returns?cursor=c%201&size=10", auth);
  });

  it("pages seller shop reviews with a cursor", async () => {
    await api.sellerShopReviews("shop-1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/shop/seller/shops/shop-1/reviews", auth);
    await api.sellerShopReviews("shop-1", "next");
    expect(client.get).toHaveBeenCalledWith("/api/v1/shop/seller/shops/shop-1/reviews?cursor=next", auth);
  });

  it("reports products and shops with reason and optional details", async () => {
    await api.reportProduct("p-1", { reason: "SCAM", details: "Fake listing" });
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/shop/products/p-1/report", { reason: "SCAM", details: "Fake listing" }, auth);
    await api.reportShop("s-1", { reason: "SPAM" });
    expect(client.post).toHaveBeenCalledWith("/api/v1/shop/shops/s-1/report", { reason: "SPAM" }, auth);
  });

  it("posts a return request to the seller order", async () => {
    const body = { reasonCode: "DAMAGED", items: [{ orderItemId: "i-1", quantity: 1, resolution: "REFUND" as const }] };
    await api.requestReturn("so-1", body);
    expect(client.post).toHaveBeenCalledWith("/api/v1/shop/me/seller-orders/so-1/returns", body, auth);
  });

  it("receives a return with an optional partial refund", async () => {
    await api.receiveReturn("shop-1", "r-1", 1250);
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/shop/seller/shops/shop-1/returns/r-1/receive", { refundAmountMinor: 1250 }, auth);
  });

  it("filters seller products by status and search", async () => {
    await api.sellerProducts("shop-1", { status: "DRAFT", q: "red dress" });
    expect(client.get).toHaveBeenCalledWith(
      "/api/v1/shop/seller/shops/shop-1/products?status=DRAFT&q=red%20dress", auth);
  });

  it("filters seller orders and inventory", async () => {
    await api.sellerOrders("shop-1", "RETURN_REQUESTED");
    expect(client.get).toHaveBeenCalledWith(
      "/api/v1/shop/seller/shops/shop-1/orders?filter=RETURN_REQUESTED", auth);
    await api.inventory("shop-1", true);
    expect(client.get).toHaveBeenCalledWith("/api/v1/shop/seller/shops/shop-1/inventory?lowOnly=true", auth);
    await api.inventoryMovements("shop-1", "inv-1");
    expect(client.get).toHaveBeenCalledWith(
      "/api/v1/shop/seller/shops/shop-1/inventory/inv-1/movements", auth);
  });

  it("updates an existing product with PUT", async () => {
    const input = { categoryId: "c", name: "n", marketCountryIds: ["m"], variants: [] };
    await api.updateProduct("shop-1", "p-1", input);
    expect(client.put).toHaveBeenCalledWith("/api/v1/shop/seller/shops/shop-1/products/p-1", input, auth);
  });
});

describe("shop api — buyer cases and community targeting", () => {
  it("opens a case on a seller order", async () => {
    const body = { reasonCode: "NOT_RECEIVED" as const, statement: "Never arrived" };
    await api.openCase("so-1", body);
    expect(client.post).toHaveBeenCalledWith("/api/v1/shop/me/seller-orders/so-1/cases", body, auth);
  });

  it("lists, reads and withdraws the buyer's cases", async () => {
    await api.myCases();
    expect(client.get).toHaveBeenCalledWith("/api/v1/shop/me/cases", auth);
    await api.myCases("next", 10);
    expect(client.get).toHaveBeenCalledWith("/api/v1/shop/me/cases?cursor=next&size=10", auth);
    await api.myCase("case-1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/shop/me/cases/case-1", auth);
    await api.withdrawCase("case-1");
    expect(client.post).toHaveBeenCalledWith("/api/v1/shop/me/cases/case-1/withdraw", {}, auth);
  });

  it("pages the shop's cases and posts the seller response", async () => {
    await api.shopCases("shop-1", "c1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/shop/seller/shops/shop-1/cases?cursor=c1", auth);
    await api.respondToCase("shop-1", "case-1", "Tracking shows delivered");
    expect(client.post).toHaveBeenCalledWith("/api/v1/shop/seller/shops/shop-1/cases/case-1/response",
      { response: "Tracking shows delivered" }, auth);
  });

  it("reads and replaces the shop's communities", async () => {
    await api.sellerShopCommunities("shop-1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/shop/seller/shops/shop-1/communities", auth);
    const body = { communityIds: ["c1", "c2"], homeCommunityId: "c1" };
    await api.replaceShopCommunities("shop-1", body);
    expect(client.put).toHaveBeenCalledWith("/api/v1/shop/seller/shops/shop-1/communities", body, auth);
  });

  it("passes the community discovery filter to product search", async () => {
    await api.search({ marketCountryId: "gb", communityId: "comm-1" });
    expect(client.get).toHaveBeenCalledWith(
      "/api/v1/shop/products?marketCountryId=gb&communityId=comm-1&size=20", auth);
    await api.search({ marketCountryId: "gb" });
    expect(client.get).toHaveBeenLastCalledWith("/api/v1/shop/products?marketCountryId=gb&size=20", auth);
  });
});

describe("shop api — payer country and manual payouts", () => {
  it("places an order with the option and payer country the quote used", async () => {
    await api.place("q-1", "opt-1", "GB");
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/shop/me/checkout/q-1/place", { paymentOptionKey: "opt-1", payerCountry: "GB" }, auth);
    await api.place("q-2");
    expect(client.post).toHaveBeenLastCalledWith("/api/v1/shop/me/checkout/q-2/place", {}, auth);
  });

  it("registers a manual payout account with the details in the body", async () => {
    const body = {
      destinationType: "BANK_ACCOUNT", providerKey: "MANUAL_PAYOUT", currencyCode: "ETB",
      bankName: "Commercial Bank", accountHolderName: "Sara T", accountNumber: "1000123456789",
    };
    await api.registerPayoutAccount("shop-1", body);
    expect(client.post).toHaveBeenCalledWith("/api/v1/shop/seller/shops/shop-1/payout-accounts", body, auth);
  });
});
