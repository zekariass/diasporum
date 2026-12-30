/**
 * "Restore purchases": restored with the store SDK, then confirmed by the
 * backend (which asks RevenueCat itself); only offered where store purchases
 * apply, and every outcome is told to the member.
 */
import React from "react";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import { en } from "@/core/i18n/en";
import { useRestorePurchases } from "@/features/billing/hooks/use-restore-purchases";
import SubscriptionScreen from "@/features/billing/screens/subscription-screen";
import PlanPickerScreen from "@/features/billing/screens/plan-picker-screen";
import type { BillingOption } from "@/features/billing/types/billing-types";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
const mockClient = { get: jest.fn(), post: jest.fn() };
const mockRc = { isAvailable: true, isConfigured: true };
const mockPurchases = {
  restorePurchases: jest.fn(),
  getOfferings: jest.fn(async () => ({ current: null })),
  purchasePackage: jest.fn(),
};

jest.mock("@/global.css", () => ({}));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient }),
}));
jest.mock("@/core/revenuecat/revenuecat-provider", () => ({
  get Purchases() {
    return mockPurchases;
  },
  useRevenueCat: () => mockRc,
}));
jest.mock("react-native-purchases", () => ({
  PURCHASES_ERROR_CODE: { PURCHASE_CANCELLED_ERROR: "1" },
  isPurchasesError: (e: unknown) =>
    typeof e === "object" && e !== null && "userCancelled" in e,
}));

const R = en.restorePurchases;
const RESTORE_PATH = "/api/v1/me/billing/store-purchases/restore";

const option = (providerKey: string): BillingOption => ({
  planKey: "SILVER",
  planDisplayName: "Silver",
  planId: "plan-1",
  priceId: `price-${providerKey}`,
  amount: 4.99,
  currencyCode: "GBP",
  billingInterval: "MONTH",
  intervalCount: 1,
  billingArrangement: "RECURRING",
  providerKey,
  providerDisplayName: providerKey,
  methods: [],
  requiresManualVerification: false,
});

const optionsView = (options: BillingOption[]) => ({
  countryId: "gb",
  countryIso2: "GB",
  defaultCurrency: "GBP",
  supportedCurrencies: ["GBP"],
  recurringBillingEnabled: true,
  prepaidTermsEnabled: false,
  options,
});

const activeSub = {
  id: "sub-1",
  userId: "u",
  planId: "plan-1",
  planKey: "SILVER",
  planDisplayName: "Premium",
  status: "ACTIVE",
  billingArrangement: "RECURRING",
  currentPeriodStart: "2026-12-01T00:00:00Z",
  currentPeriodEnd: "2027-01-01T00:00:00Z",
  cancelAtPeriodEnd: false,
};

const premiumInfo = { entitlements: { active: { premium: { identifier: "premium" } } } };
const noPremiumInfo = { entitlements: { active: {} } };

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockRc.isAvailable = true;
  mockRc.isConfigured = true;
  alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
});

afterEach(() => alertSpy.mockRestore());

describe("useRestorePurchases — where it is offered", () => {
  it("is hidden where RevenueCat isn't available (web or unconfigured)", async () => {
    mockRc.isAvailable = false;
    const { result } = await renderHook(() =>
      useRestorePurchases({ options: [option("REVENUECAT")] }),
    );
    expect(result.current.available).toBe(false);

    mockRc.isAvailable = true;
    mockRc.isConfigured = false;
    const second = await renderHook(() => useRestorePurchases());
    expect(second.result.current.available).toBe(false);
    expect(mockClient.get).not.toHaveBeenCalled();
  });

  it("is hidden when the country has no store plans", async () => {
    const { result } = await renderHook(() =>
      useRestorePurchases({ options: [option("ARIFPAY")] }),
    );
    expect(result.current.available).toBe(false);
  });

  it("is shown when the given options include store plans", async () => {
    const { result } = await renderHook(() =>
      useRestorePurchases({ options: [option("ARIFPAY"), option("REVENUECAT")] }),
    );
    expect(result.current.available).toBe(true);
    expect(mockClient.get).not.toHaveBeenCalled();
  });

  it("loads the options itself when the screen has none", async () => {
    mockClient.get.mockResolvedValue(optionsView([option("REVENUECAT")]));
    const { result } = await renderHook(() => useRestorePurchases());
    await waitFor(() => expect(result.current.available).toBe(true));
    expect(mockClient.get).toHaveBeenCalledWith("/api/v1/me/billing/options", { authenticated: true });
  });
});

describe("useRestorePurchases — restoring", () => {
  async function restoreWith(onRestored = jest.fn()) {
    const { result } = await renderHook(() =>
      useRestorePurchases({ options: [option("REVENUECAT")], onRestored }),
    );
    await act(async () => {
      await result.current.restore();
    });
    return { result, onRestored };
  }

  it("restores with the store, has the backend confirm, and refreshes", async () => {
    mockPurchases.restorePurchases.mockResolvedValue(premiumInfo);
    mockClient.post.mockResolvedValue({ status: "RESTORED", subscription: activeSub });

    const { result, onRestored } = await restoreWith();

    expect(mockPurchases.restorePurchases).toHaveBeenCalledTimes(1);
    expect(mockClient.post).toHaveBeenCalledWith(RESTORE_PATH, {}, { authenticated: true });
    expect(onRestored).toHaveBeenCalledWith({ status: "RESTORED", subscription: activeSub });
    expect(alertSpy).toHaveBeenCalledWith(R.successTitle, R.successBody);
    expect(result.current.restoring).toBe(false);
  });

  it("says there is nothing to restore without asking the backend when the store has nothing", async () => {
    mockPurchases.restorePurchases.mockResolvedValue(noPremiumInfo);
    const { onRestored } = await restoreWith();
    expect(mockClient.post).not.toHaveBeenCalled();
    expect(onRestored).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(R.nothingTitle, R.nothingBody);
  });

  it("goes by the backend when it finds nothing for this account", async () => {
    mockPurchases.restorePurchases.mockResolvedValue(premiumInfo);
    mockClient.post.mockResolvedValue({ status: "NOTHING_TO_RESTORE", subscription: null });
    const { onRestored } = await restoreWith();
    expect(onRestored).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(R.nothingTitle, R.nothingBody);
  });

  it("does not claim success while the backend is still settling", async () => {
    mockPurchases.restorePurchases.mockResolvedValue(premiumInfo);
    mockClient.post.mockResolvedValue({ status: "PENDING", subscription: null });
    const { onRestored } = await restoreWith();
    expect(onRestored).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(R.pendingTitle, R.pendingBody);
  });

  it("explains backend errors in plain words", async () => {
    mockPurchases.restorePurchases.mockResolvedValue(premiumInfo);
    mockClient.post.mockRejectedValueOnce(
      new ApiError({ code: "SERVER_ERROR", httpStatus: 503, backendCode: "STORE_PURCHASES_UNAVAILABLE" }),
    );
    await restoreWith();
    expect(alertSpy).toHaveBeenLastCalledWith(R.errorTitle, R.unavailable);

    mockClient.post.mockRejectedValueOnce(
      new ApiError({ code: "CONFLICT", httpStatus: 409, backendCode: "STORE_PURCHASE_NOT_RECOGNISED" }),
    );
    await restoreWith();
    expect(alertSpy).toHaveBeenLastCalledWith(R.errorTitle, R.notRecognised);
  });

  it("shows an error when the store restore fails", async () => {
    mockPurchases.restorePurchases.mockRejectedValue(new Error("StoreKit exploded"));
    await restoreWith();
    expect(mockClient.post).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(R.errorTitle, R.errorBody);
  });

  it("stays quiet when the member cancels the store sign-in", async () => {
    mockPurchases.restorePurchases.mockRejectedValue({ code: "1", userCancelled: true });
    await restoreWith();
    expect(alertSpy).not.toHaveBeenCalled();
  });
});

function wrap(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}>
      {ui}
    </SafeAreaProvider>,
  );
}

describe("Premium screens", () => {
  it("Premium settings: restoring re-reads the subscription", async () => {
    let subscription: typeof activeSub | null = null;
    mockClient.get.mockImplementation(async (path: string) =>
      path.endsWith("/options")
        ? optionsView([option("REVENUECAT")])
        : { subscription, price: null },
    );
    mockPurchases.restorePurchases.mockResolvedValue(premiumInfo);
    mockClient.post.mockImplementation(async () => {
      subscription = activeSub;
      return { status: "RESTORED", subscription: activeSub };
    });

    await wrap(<SubscriptionScreen />);
    const button = await screen.findByLabelText(R.action);
    await act(async () => {
      fireEvent.press(button);
    });

    await waitFor(() => expect(screen.getByText("Premium")).toBeTruthy());
    expect(alertSpy).toHaveBeenCalledWith(R.successTitle, R.successBody);
  });

  it("Plans: offered only where the country sells through the store", async () => {
    mockClient.get.mockResolvedValue(optionsView([option("ARIFPAY")]));
    const first = await wrap(<PlanPickerScreen />);
    await screen.findByText("Silver");
    expect(screen.queryByLabelText(R.action)).toBeNull();
    await first.unmount();

    mockClient.get.mockResolvedValue(optionsView([option("REVENUECAT")]));
    await wrap(<PlanPickerScreen />);
    expect(await screen.findByLabelText(R.action)).toBeTruthy();
  });

  it("Plans: after a restore the member lands on their subscription", async () => {
    mockClient.get.mockResolvedValue(optionsView([option("REVENUECAT")]));
    mockPurchases.restorePurchases.mockResolvedValue(premiumInfo);
    mockClient.post.mockResolvedValue({ status: "RESTORED", subscription: activeSub });

    await wrap(<PlanPickerScreen />);
    const button = await screen.findByLabelText(R.action);
    await act(async () => {
      fireEvent.press(button);
    });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/billing"));
  });
});
