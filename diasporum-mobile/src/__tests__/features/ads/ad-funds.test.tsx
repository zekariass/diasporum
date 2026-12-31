/**
 * "Add funds" and conversion reporting: funding helpers, the Add funds / transfer proof /
 * billing screens and the analytics conversion cards, against a mocked api client.
 */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import AddFundsScreen from "@/features/ads/screens/add-funds-screen";
import AdsAnalyticsScreen from "@/features/ads/screens/analytics-screen";
import AdsBillingScreen from "@/features/ads/screens/billing-screen";
import DepositTransferScreen from "@/features/ads/screens/deposit-transfer-screen";
import { createAdvertiserApi } from "@/features/ads/services/advertiser-api";
import type { CampaignView, DepositCheckoutView, DepositView, FundingView } from "@/features/ads/types/advertiser-types";
import {
  checkAmount,
  depositAction,
  depositNextStep,
  friendlyFundingMessage,
  fundableCampaigns,
  depositStatusLabel,
  openDeposits,
  pollDepositPayment,
} from "@/features/ads/utils/ad-funding";
import { conversionRate, summarizeRows } from "@/features/ads/utils/ad-reporting";
import { handedOffPaymentPage } from "@/shared/payments/payment-page-handoff";

jest.setTimeout(20_000);

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
let mockParams: Record<string, string> = {};
const mockApiClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };

jest.mock("@/global.css", () => ({}));
jest.mock("@/core/navigation/app-tab-bar", () => ({ AppTabBar: () => null }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("@react-native-community/datetimepicker", () => ({ __esModule: true, default: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn(() => "attempt-1") }));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: false })),
  launchImageLibraryAsync: jest.fn(),
}));
const mockStore = { products: {} as Record<string, unknown>, loading: false, purchase: jest.fn() };
jest.mock("@/features/billing/hooks/use-store-products", () => ({ useStoreProducts: () => mockStore }));
jest.mock("@/shared/services/media-upload", () => ({ uploadMedia: jest.fn() }));
jest.mock("expo-router", () => {
  const { useEffect } = jest.requireActual("react");
  return {
    get router() {
      return mockRouter;
    },
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void) => useEffect(cb, [cb]),
  };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockApiClient, session: null }),
}));

const AUTH = expect.objectContaining({ authenticated: true });

function mount(component: React.ReactElement) {
  return render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}
    >
      {component}
    </SafeAreaProvider>,
  );
}

function funding(over: Partial<FundingView> = {}): FundingView {
  return {
    campaignId: "c1",
    status: "PENDING_PAYMENT",
    chargeModel: "CPC",
    currencyCode: "GBP",
    fundedMinor: 0,
    amountDueMinor: 10000,
    minAmountMinor: 1,
    maxAmountMinor: 10000,
    fundable: true,
    reason: null,
    methods: [
      { providerKey: "BANK_TRANSFER", displayName: "Manual transfer", methods: ["BANK_TRANSFER"], requiresManualVerification: true },
      { providerKey: "ARIFPAY", displayName: "ArifPay", methods: ["CARD"], requiresManualVerification: false },
    ],
    payWith: "LOCAL",
    packs: [],
    ...over,
  };
}

function checkout(over: Partial<DepositCheckoutView> = {}): DepositCheckoutView {
  return {
    depositId: "o1",
    paymentId: "p1",
    campaignId: "c1",
    amountMinor: 5000,
    currencyCode: "GBP",
    providerKey: "BANK_TRANSFER",
    status: "PENDING",
    instructions: "Transfer to account 123",
    details: { paymentReference: "DSP-ABC", returnUrlPrefix: "https://x" },
    ...over,
  };
}

function deposit(over: Partial<DepositView> = {}): DepositView {
  return {
    depositId: "o1",
    paymentId: "p1",
    campaignId: "c1",
    campaignName: "Diwali offers",
    amountMinor: 5000,
    currencyCode: "GBP",
    providerKey: "BANK_TRANSFER",
    requiresManualVerification: true,
    status: "AWAITING_PAYMENT",
    rejectionReason: null,
    createdAt: "2026-12-01T10:00:00Z",
    paidAt: null,
    ...over,
  };
}

function campaign(over: Partial<CampaignView> = {}): CampaignView {
  return {
    id: "c1",
    individualUserId: "u1",
    businessAccountId: null,
    name: "Diwali offers",
    status: "PENDING_PAYMENT",
    currencyCode: "GBP",
    fundedMinor: 0,
    timezone: "Europe/London",
    creatives: [],
    ...over,
  } as CampaignView;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.products = {};
  mockParams = {};
});

describe("funding helpers", () => {
  it("offers only campaigns the backend can fund", () => {
    const ids = fundableCampaigns([
      campaign({ id: "a", status: "DRAFT" }),
      campaign({ id: "b", status: "PENDING_PAYMENT" }),
      campaign({ id: "c", status: "BUDGET_EXHAUSTED" }),
      campaign({ id: "d", status: "COMPLETED" }),
    ]).map((c) => c.id);
    expect(ids).toEqual(["b", "c"]);
  });

  it("checks the amount against the allowed range", () => {
    expect(checkAmount("50", funding())).toEqual({ amountMinor: 5000, error: null });
    expect(checkAmount("100.01", funding()).amountMinor).toBeNull();
    expect(checkAmount("0", funding()).amountMinor).toBeNull();
    expect(checkAmount("abc", funding()).error).toContain("£");
  });

  it("routes a started deposit to the hosted page, the transfer form or done", () => {
    expect(depositNextStep(checkout())).toEqual({ kind: "transfer" });
    expect(depositNextStep(checkout({ status: "SUCCEEDED" }))).toEqual({ kind: "done" });
    expect(
      depositNextStep(checkout({ status: "REQUIRES_ACTION", details: { paymentUrl: "https://pay.example/s", returnUrlPrefix: "https://api/r" } })),
    ).toEqual({ kind: "hosted", url: "https://pay.example/s", returnUrlPrefix: "https://api/r" });
    // Never opens a non-https page.
    expect(depositNextStep(checkout({ status: "REQUIRES_ACTION", details: { paymentUrl: "http://x" } }))).toEqual({ kind: "transfer" });
  });

  it("knows what the advertiser can still do about a deposit", () => {
    expect(depositAction(deposit())).toBe("proof");
    expect(depositAction(deposit({ requiresManualVerification: false }))).toBe("confirm");
    expect(depositAction(deposit({ status: "PROOF_REJECTED" }))).toBe("proof");
    expect(depositAction(deposit({ status: "AWAITING_VERIFICATION" }))).toBeNull();
    expect(depositAction(deposit({ status: "REFUNDED" }))).toBeNull();
    expect(openDeposits([deposit({ status: "REFUNDED" })])).toEqual([]);
    expect(depositStatusLabel("REFUNDED")).toBe("Refunded");
    expect(openDeposits([deposit({ status: "PAID" }), deposit({ depositId: "o2" }), deposit({ status: "FAILED" }), deposit({ depositId: "o3", providerKey: "REVENUECAT" })]).map((d) => d.depositId)).toEqual(["o2"]);
  });

  it("maps funding error codes to friendly copy", () => {
    const err = (code: string) => new ApiError({ status: 409, message: code, backendCode: code } as never);
    expect(friendlyFundingMessage(err("AD_CAMPAIGN_FULLY_FUNDED"), "x")).toBe("This campaign is fully funded.");
    expect(friendlyFundingMessage(err("AD_DEPOSIT_AMOUNT_INVALID"), "x")).toBe("That amount isn't allowed for this campaign.");
    expect(friendlyFundingMessage(err("SOMETHING_ELSE"), "fallback")).toBe("fallback");
  });

  it("polls the payment until it is final", async () => {
    const confirm = jest
      .fn()
      .mockResolvedValueOnce({ paymentId: "p1", status: "PENDING" })
      .mockResolvedValueOnce({ paymentId: "p1", status: "SUCCEEDED" });
    const state = await pollDepositPayment(confirm, { sleep: async () => undefined });
    expect(state.status).toBe("SUCCEEDED");
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("computes the conversion rate per valid click", () => {
    expect(conversionRate(3, 10)).toBe(0.3);
    expect(conversionRate(3, 0)).toBeNull();
    expect(conversionRate(5, 2)).toBe(1);
    const summary = summarizeRows([
      { date: "2026-12-01", creativeId: null, placementCode: null, communityId: null, impressions: 100, clicks: 12, invalidClicks: 2, costMinor: 10, conversions: 2 },
      { date: "2026-12-02", creativeId: null, placementCode: null, communityId: null, impressions: 100, clicks: 0, invalidClicks: 0, costMinor: 0 },
    ]);
    expect(summary.conversions).toBe(2);
    expect(summary.conversionRate).toBe(0.2);
  });
});

describe("advertiser funding api", () => {
  it("calls the ads funding and billing payment endpoints", async () => {
    const client = { get: jest.fn(async () => ({})), post: jest.fn(async () => ({})) };
    const api = createAdvertiserApi(client as never);
    await api.funding("c 1");
    expect(client.get).toHaveBeenLastCalledWith("/api/v1/ads/campaigns/c%201/funding", AUTH);
    await api.startDeposit("c1", { amountMinor: 100, providerKey: "ARIFPAY", method: "CARD", payerPhone: " ", idempotencyKey: "k" });
    expect(client.post).toHaveBeenLastCalledWith(
      "/api/v1/ads/campaigns/c1/deposits",
      { amountMinor: 100, providerKey: "ARIFPAY", method: "CARD", payerPhone: undefined, idempotencyKey: "k" },
      AUTH,
    );
    await api.deposits();
    expect(client.get).toHaveBeenLastCalledWith("/api/v1/ads/deposits", AUTH);
    await api.confirmDepositPayment("p1");
    expect(client.post).toHaveBeenLastCalledWith("/api/v1/me/billing/payments/p1/confirm", {}, AUTH);
  });
});

describe("AddFundsScreen", () => {
  it("starts a manual transfer and opens the transfer form", async () => {
    mockParams = { campaignId: "c1" };
    mockApiClient.get.mockResolvedValue(funding());
    mockApiClient.post.mockResolvedValue(checkout());
    await mount(<AddFundsScreen />);

    const amount = await screen.findByLabelText("Amount (GBP)");
    await fireEvent.changeText(amount, "500");
    await fireEvent.press(screen.getByLabelText("Continue to payment"));
    expect(await screen.findByText(/Enter an amount between/)).toBeTruthy();
    expect(mockApiClient.post).not.toHaveBeenCalled();

    await fireEvent.changeText(amount, "50");
    await fireEvent.press(screen.getByLabelText("Continue to payment"));
    await waitFor(() =>
      expect(mockApiClient.post).toHaveBeenCalledWith(
        "/api/v1/ads/campaigns/c1/deposits",
        expect.objectContaining({ amountMinor: 5000, providerKey: "BANK_TRANSFER", method: "BANK_TRANSFER", idempotencyKey: "attempt-1" }),
        AUTH,
      ),
    );
    // Only the payment id goes in the route; the transfer screen loads its details from the server.
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/ads/funds/transfer", params: { paymentId: "p1" } });
  });

  it("opens the hosted checkout for an online method", async () => {
    mockParams = { campaignId: "c1" };
    mockApiClient.get.mockResolvedValue(funding({ chargeModel: "FLAT", minAmountMinor: 10000, maxAmountMinor: 10000 }));
    mockApiClient.post.mockResolvedValue(
      checkout({ providerKey: "ARIFPAY", status: "REQUIRES_ACTION", details: { paymentUrl: "https://pay.example/s" } }),
    );
    await mount(<AddFundsScreen />);

    expect(await screen.findByText("This campaign has a flat fee of £100.00, paid in full.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("ArifPay"));
    await fireEvent.press(screen.getByLabelText("Continue to payment"));
    // Only the payment id goes in the route; the page is handed to the checkout screen in memory.
    await waitFor(() =>
      expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/ads/funds/checkout", params: { paymentId: "p1" } }),
    );
    expect(handedOffPaymentPage("adDeposit", "p1")).toEqual({ url: "https://pay.example/s", returnUrlPrefix: null });
    expect(mockApiClient.post).toHaveBeenCalledWith(
      "/api/v1/ads/campaigns/c1/deposits",
      expect.objectContaining({ amountMinor: 10000, providerKey: "ARIFPAY", method: "CARD" }),
      AUTH,
    );
  });

  it("explains why a campaign cannot be funded", async () => {
    mockParams = { campaignId: "c1" };
    mockApiClient.get.mockResolvedValue(funding({ fundable: false, reason: "AD_NO_PAYMENT_METHOD", methods: [] }));
    await mount(<AddFundsScreen />);
    expect(await screen.findByText("No payment method is available for this campaign in your country yet.")).toBeTruthy();
    expect(screen.queryByLabelText("Continue to payment")).toBeNull();
  });

  it("lets the advertiser pick a fundable campaign", async () => {
    mockApiClient.get.mockImplementation((url: string) =>
      Promise.resolve(
        url === "/api/v1/ads/campaigns"
          ? { items: [campaign(), campaign({ id: "c2", name: "Old draft", status: "DRAFT" })] }
          : funding(),
      ),
    );
    await mount(<AddFundsScreen />);
    expect(await screen.findByText("Diwali offers")).toBeTruthy();
    expect(screen.queryByText("Old draft")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Diwali offers"));
    expect(await screen.findByLabelText("Amount (GBP)")).toBeTruthy();
    expect(mockApiClient.get).toHaveBeenCalledWith("/api/v1/ads/campaigns/c1/funding", AUTH);
  });
});

describe("AddFundsScreen with the app store", () => {
  const packs = [
    { id: "small", views: 1000, days: 3, storeProductId: "boost_1k" },
    { id: "big", views: 5000, days: 7, storeProductId: "boost_5k" },
    { id: "unsold", views: 9000, days: 7, storeProductId: "boost_9k" },
  ];
  const storeFunding = () =>
    funding({
      payWith: "STORE",
      packs,
      methods: [{ providerKey: "REVENUECAT", displayName: "RevenueCat", methods: ["IN_APP"], requiresManualVerification: false }],
    } as never);

  beforeEach(() => {
    mockParams = { campaignId: "c1" };
    mockApiClient.get.mockImplementation(() => Promise.resolve(storeFunding()));
    mockStore.products = {
      boost_1k: { identifier: "boost_1k", priceString: "£4.99" },
      boost_5k: { identifier: "boost_5k", priceString: "£19.99" },
    };
  });

  it("sells the packs the store has, at the store's price, and waits for the server", async () => {
    mockStore.purchase.mockResolvedValue(true);
    mockApiClient.post.mockImplementation((url: string) =>
      Promise.resolve(url.endsWith("/confirm") ? { paymentId: "p1", status: "SUCCEEDED" } : checkout({ providerKey: "REVENUECAT" })),
    );
    await mount(<AddFundsScreen />);

    expect(await screen.findByText("Buy for £19.99")).toBeTruthy();
    expect(screen.queryByText("9,000 views")).toBeNull();
    expect(screen.queryByLabelText("Amount (GBP)")).toBeNull();
    await fireEvent.press(screen.getByText("1,000 views"));
    await fireEvent.press(screen.getByLabelText("Buy for £4.99"));

    expect(await screen.findByText("Funds added")).toBeTruthy();
    expect(mockApiClient.post).toHaveBeenCalledWith(
      "/api/v1/ads/campaigns/c1/deposits",
      expect.objectContaining({ packId: "small", providerKey: "REVENUECAT", idempotencyKey: "attempt-1" }),
      AUTH,
    );
    expect(mockStore.purchase).toHaveBeenCalledWith(mockStore.products.boost_1k);
  });

  it("goes back to the packs when the store sheet is closed", async () => {
    mockStore.purchase.mockResolvedValue(false);
    mockApiClient.post.mockResolvedValue(checkout({ providerKey: "REVENUECAT" }));
    await mount(<AddFundsScreen />);
    await fireEvent.press(await screen.findByLabelText("Buy for £19.99"));
    await waitFor(() => expect(mockStore.purchase).toHaveBeenCalled());
    expect(await screen.findByLabelText("Buy for £19.99")).toBeTruthy();
    expect(mockApiClient.post).toHaveBeenCalledTimes(1);
  });

  it("never says a bought pack failed when only the check did", async () => {
    mockStore.purchase.mockResolvedValue(true);
    mockApiClient.post.mockImplementation((url: string) =>
      url.endsWith("/confirm") ? Promise.reject(new Error("offline")) : Promise.resolve(checkout({ providerKey: "REVENUECAT" })),
    );
    await mount(<AddFundsScreen />);
    await fireEvent.press(await screen.findByLabelText("Buy for £19.99"));
    expect(await screen.findByText("Payment processing")).toBeTruthy();
  });

  it("says so when the store has nothing to sell", async () => {
    mockStore.products = {};
    await mount(<AddFundsScreen />);
    expect(await screen.findByText(/App Store can't be reached right now/)).toBeTruthy();
  });
});

describe("DepositTransferScreen", () => {
  /** What a forged link would carry: someone else's account, amount and reference. */
  const FORGED = JSON.stringify(
    checkout({
      amountMinor: 999900,
      instructions: "Transfer to account 6666 at Evil Bank",
      details: { paymentReference: "EVIL-REF", iban: "XX00 EVIL 0000" },
    }),
  );

  it("never shows bank details, an amount or a reference from the link", async () => {
    mockParams = { paymentId: "p1", result: FORGED };
    mockApiClient.get.mockResolvedValue({
      paymentId: "p1",
      status: "PENDING",
      amount: 500,
      currencyCode: "ETB",
      paymentReference: "DSP-ABC",
      accounts: [{ bank: "TELEBIRR", bankName: "telebirr", accountName: "Diasporum", accountNumber: "0911000000" }],
      proof: null,
    });
    await mount(<DepositTransferScreen />);

    expect(await screen.findByLabelText("Transaction reference")).toBeTruthy();
    expect(mockApiClient.get).toHaveBeenCalledWith(expect.stringContaining("/payments/p1/transfer"), expect.anything());
    expect(screen.queryByText(/Evil Bank/)).toBeNull();
    expect(screen.queryByText(/EVIL-REF/)).toBeNull();
    expect(screen.queryByText(/XX00 EVIL 0000/)).toBeNull();
    expect(screen.queryByText(/9,999/)).toBeNull();
  });

  it("settles a transfer the bank confirms", async () => {
    mockParams = { paymentId: "p1" };
    mockApiClient.get.mockResolvedValue({
      paymentId: "p1",
      status: "PENDING",
      amount: 500,
      currencyCode: "ETB",
      paymentReference: "DSP-ABC",
      accounts: [{ bank: "TELEBIRR", bankName: "telebirr", accountName: "Diasporum", accountNumber: "0911000000" }],
      proof: null,
    });
    mockApiClient.post.mockResolvedValue({ id: "pf1", status: "VERIFIED", check: "VERIFIED" });
    await mount(<DepositTransferScreen />);

    await fireEvent.changeText(await screen.findByLabelText("Transaction reference"), "TX-1");
    await fireEvent.press(screen.getByLabelText("Check my transfer"));
    expect(await screen.findByText("The payment is confirmed and the funds are on your campaign's budget.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Back to billing"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/ads/billing");
  });
});

describe("AdsBillingScreen", () => {
  it("offers Add funds and lists payments in progress", async () => {
    mockApiClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/ads/campaigns") return Promise.resolve({ items: [campaign()] });
      if (url === "/api/v1/ads/deposits")
        return Promise.resolve({
          items: [
            deposit({ status: "PROOF_REJECTED", rejectionReason: "Unreadable receipt" }),
            deposit({ depositId: "o2", status: "PAID" }),
          ],
        });
      return Promise.resolve({ items: [] });
    });
    await mount(<AdsBillingScreen />);

    expect(await screen.findByText(/Funds you add appear here/)).toBeTruthy();
    expect(screen.queryByText(/not currently available/)).toBeNull();
    const row = await screen.findByLabelText("£50.00 · Diwali offers");
    expect(screen.getByText(/Proof rejected — Unreadable receipt/)).toBeTruthy();
    await fireEvent.press(row);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/ads/funds/transfer", params: { paymentId: "p1" } });

    await fireEvent.press(screen.getByLabelText("Add funds"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/ads/funds");
  });
});

describe("AdsAnalyticsScreen", () => {
  it("reports conversions and the conversion rate", async () => {
    const today = new Date().toISOString().slice(0, 10);
    mockApiClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/ads/campaigns") return Promise.resolve({ items: [campaign({ status: "ACTIVE" })] });
      if (url.startsWith("/api/v1/ads/campaigns/c1/metrics"))
        return Promise.resolve({
          items: [{ date: today, creativeId: null, placementCode: "FEED_NATIVE", communityId: null, impressions: 1000, clicks: 12, invalidClicks: 2, costMinor: 500, conversions: 3 }],
        });
      return Promise.resolve({ items: [] });
    });
    await mount(<AdsAnalyticsScreen />);

    expect(await screen.findByText("Conversion rate")).toBeTruthy();
    expect(screen.getByText("30.0%")).toBeTruthy();
    expect(screen.getByText("Conversions")).toBeTruthy();
    expect(screen.getByText(/within 7 days of the click/)).toBeTruthy();
    expect(screen.queryByText(/not implemented in the backend/)).toBeNull();
  });
});
