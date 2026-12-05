/** The seller's "show town on product pages" choice and the line buyers see. */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import SellerShopSettingsScreen from "@/features/shop/screens/seller-shop-settings-screen";
import { dispatchLine } from "@/features/shop/utils/delivery";

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image-picker", () => ({}));
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({ shopId: "s1" }) }));
jest.mock("@/core/session/session-provider", () => ({ useSession: () => ({ apiClient: mockClient }) }));
jest.mock("@/features/shop/services/shop-media", () => ({ uploadShopImage: jest.fn() }));
jest.mock("@/features/shop/components/shop-communities-editor", () => ({ ShopCommunitiesEditor: () => null }));
jest.mock("@/features/shop/components/shop-policy-editor", () => ({ ShopPolicyEditor: () => null }));

const detail = (showOriginTown: boolean, city: string | null = "Leeds") => ({
  shop: { id: "s1", name: "Tsion Crafts", description: "Handmade", status: "ACTIVE", showOriginTown },
  logoUrl: null,
  coverUrl: null,
  gallery: [],
  policies: [],
  shippingProfile: city ? { origin: { city } } : null,
});

const mount = () =>
  render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <SellerShopSettingsScreen />
    </SafeAreaProvider>,
  );

beforeEach(() => jest.clearAllMocks());

describe("shop town setting", () => {
  it("is off until the seller turns it on, and saves without touching unsaved edits", async () => {
    mockClient.get.mockResolvedValue(detail(false));
    mockClient.put.mockResolvedValue(detail(true));
    await mount();

    const toggle = await screen.findByLabelText("Show town on product pages");
    expect(toggle.props.accessibilityState.checked).toBe(false);
    await fireEvent.changeText(screen.getByDisplayValue("Tsion Crafts"), "Half-typed");
    await fireEvent.press(toggle);

    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/shop/seller/shops/s1",
        { name: "Tsion Crafts", description: "Handmade", showOriginTown: true },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText(/Buyers see “Dispatches from Leeds”/)).toBeTruthy();
    expect(screen.getByDisplayValue("Half-typed")).toBeTruthy();
  });

  it("cannot be turned on without a dispatch address", async () => {
    mockClient.get.mockResolvedValue(detail(false, null));
    await mount();

    const toggle = await screen.findByLabelText("Show town on product pages");
    expect(toggle.props.accessibilityState.disabled).toBe(true);
  });

  it("adds the town to the dispatch line only when the server sends it", () => {
    const shipping = { handlingMinDays: 1, handlingMaxDays: 2, methods: [] };
    expect(dispatchLine(shipping)).toBe("Dispatches in 1–2 days");
    expect(dispatchLine({ ...shipping, originTown: "Leeds" })).toBe("Dispatches from Leeds in 1–2 days");
  });
});
