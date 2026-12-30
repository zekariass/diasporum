import React from "react";
import { render, waitFor } from "@testing-library/react-native";

import PlanPickerScreen from "@/features/billing/screens/plan-picker-screen";

const mockApi = {
  options: jest.fn(),
  benefits: jest.fn(),
};
jest.mock("@/features/billing/hooks/use-billing-api", () => ({ useBillingApi: () => mockApi }));
jest.mock("@/features/billing/hooks/use-revenuecat-purchase", () => ({
  useRevenueCatPurchase: () => ({ available: false, packages: [] }),
}));
jest.mock("react-native-purchases", () => ({ PURCHASES_ERROR_CODE: {}, isPurchasesError: () => false }));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));

describe("PlanPickerScreen", () => {
  it("still says what Premium adds where it has no price yet", async () => {
    mockApi.options.mockResolvedValue({ options: [] });
    mockApi.benefits.mockResolvedValue({
      premium: false,
      benefits: [],
      offer: {
        planKey: "SILVER", planName: "Premium", description: null,
        benefits: [{ featureKey: "PREMIUM_BADGE", limit: null, period: null, scope: null, remaining: null, settings: {} }],
      },
    });
    const view = await render(<PlanPickerScreen />);
    await waitFor(() => expect(view.getByText("Premium isn't on sale in your country yet.")).toBeTruthy());
    expect(view.getByText("Premium badge")).toBeTruthy();
  });
});
