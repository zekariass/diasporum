/**
 * Backend rules reflected in the Shop screens: friendly reasons for refused actions, the community
 * module gate, re-review after material edits, and role limits on prices/discounts.
 */
import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import BrowseScreen from "@/features/shop/screens/browse-screen";
import ProductDetailScreen from "@/features/shop/screens/product-detail-screen";
import ReviewScreen from "@/features/shop/screens/review-screen";
import SellerProductEditorScreen from "@/features/shop/screens/seller-product-editor-screen";
import SellerProductsScreen from "@/features/shop/screens/seller-products-screen";
import SellerShopSettingsScreen from "@/features/shop/screens/seller-shop-settings-screen";
import { SellerDiscountsPanel } from "@/features/shop/components/seller-discounts-panel";
import { resetChosenMarketForTests } from "@/features/shop/services/market-preference";
import { createShopApi } from "@/features/shop/services/shop-api";
import { ApiError } from "@/core/api/api-error";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "key-1" }));
jest.mock("expo-web-browser", () => ({}));
jest.mock("expo-linking", () => ({ openURL: jest.fn() }));
jest.mock("expo-image-picker", () => ({}));
jest.mock("@react-native-community/datetimepicker", () => ({ __esModule: true, default: () => null }));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));
jest.mock("expo-router", () => {
  const ReactActual = jest.requireActual<typeof import("react")>("react");
  return {
    useRouter: () => mockRouter,
    router: mockRouter,
    useLocalSearchParams: () => mockParams,
    usePathname: () => "/shop/browse",
    useFocusEffect: (effect: () => void) => ReactActual.useEffect(effect, [effect]),
  };
});
jest.mock("@/core/session/session-provider", () => {
  const session = { me: { id: "me" }, activeCommunityId: "community-1", memberships: [], access: { communities: [] },
    profile: { currentCountryId: "gb", displayName: "Sara T." } };
  return { useSession: () => ({ apiClient: mockClient, session }) };
});
jest.mock("@/features/shop/services/payment-session", () => ({ openOrderPayment: jest.fn() }));

const gbp = (amountMinor: number) => ({ amountMinor, currencyCode: "GBP", exponent: 2 });
const MARKET = { countryId: "gb", countryName: "United Kingdom", iso2: "GB", flagEmoji: null, defaultCurrency: "GBP",
  supportedCurrencies: ["GBP"], marketStatus: "ACTIVE" };
const PRODUCT = {
  id: "p1",
  shop: { shopId: "s1", shopName: "Tsion Crafts", logoUrl: null, sellerType: "INDIVIDUAL", sellerVerificationStatus: "UNVERIFIED", ratingAverage: 4.9, ratingCount: 212 },
  name: "Habesha kemis", description: "Hand-spun cotton.", brand: null, condition: "NEW", media: [],
  variants: [{ id: "v-m", label: "M", price: gbp(8500), available: true }],
  variantAxes: [],
  marketAvailability: { status: "ENABLED", purchasable: true, reason: null },
  shipping: { handlingMinDays: 1, handlingMaxDays: 2, methods: [] }, favourited: false,
};
const refused = (status: number, code: string) => ApiError.fromHttpResponse(status, { code, message: code });

function mount(element: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      {element}
    </SafeAreaProvider>,
  );
}

let alert: jest.SpyInstance;
/** Presses a button of the alert the screen raised, inside act so its state updates are flushed. */
const pressAlertButton = async (buttons: { text: string; onPress?: () => unknown }[], text: string) => {
  await act(async () => { await buttons.find((b) => b.text === text)?.onPress?.(); });
};
const lastAlert = (title: string) => alert.mock.calls.filter((c) => c[0] === title).at(-1);

beforeEach(() => {
  jest.clearAllMocks();
  resetChosenMarketForTests();
  mockParams = {};
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
    if (url.startsWith("/api/v1/shop/categories")) return Promise.resolve([]);
    if (url.startsWith("/api/v1/shop/products/p1/reviews")) return Promise.resolve({ items: [], nextCursor: null });
    if (url.startsWith("/api/v1/shop/products/p1?")) return Promise.resolve(PRODUCT);
    if (url.startsWith("/api/v1/shop/me/cart/count")) return Promise.resolve({ count: 0 });
    return Promise.resolve({ items: [], nextCursor: null });
  });
  mockClient.post.mockResolvedValue({});
});

describe("Refused buyer actions", () => {
  it.each([
    ["CANNOT_BUY_OWN_PRODUCT", "You can't buy from your own shop."],
    ["SELLER_UNAVAILABLE", "This seller isn't taking orders right now."],
    ["PRODUCT_UNAVAILABLE", "This item is no longer available."],
  ])("explains %s when adding to the cart", async (code, message) => {
    mockParams = { id: "p1", market: "gb" };
    mockClient.post.mockRejectedValue(refused(409, code));
    await mount(<ProductDetailScreen />);
    await fireEvent.press(await screen.findByLabelText("Add to cart"));
    await waitFor(() => expect(lastAlert("Could not add to cart")?.[1]).toBe(message));
  });

  it("explains a refused review of the buyer's own shop", async () => {
    mockParams = { orderItemId: "oi1", productName: "Kemis" };
    mockClient.post.mockRejectedValue(refused(409, "CANNOT_REVIEW_OWN_SHOP"));
    await mount(<ReviewScreen />);
    await fireEvent.press(screen.getByLabelText("Submit review"));
    await waitFor(() => expect(lastAlert("Review failed")?.[1]).toBe("You can't review your own shop or its products."));
  });
});

describe("Shop module gate (403 COMMUNITY_MODULE_NOT_AVAILABLE)", () => {
  it("shows a calm state on the product page instead of an error", async () => {
    mockParams = { id: "p1", market: "gb" };
    mockClient.get.mockImplementation((url: string) => url.startsWith("/api/v1/shop/products/p1?")
      ? Promise.reject(refused(403, "COMMUNITY_MODULE_NOT_AVAILABLE")) : Promise.resolve([MARKET]));
    await mount(<ProductDetailScreen />);
    expect(await screen.findByText("Shop isn't available in this community")).toBeTruthy();
    expect(screen.queryByText("Something went wrong")).toBeNull();
    expect(screen.queryByLabelText("Try again")).toBeNull();
  });

  it("shows a calm state when browsing", async () => {
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
      if (url.startsWith("/api/v1/shop/products?")) return Promise.reject(refused(403, "COMMUNITY_MODULE_NOT_AVAILABLE"));
      if (url.startsWith("/api/v1/shop/me/cart/count")) return Promise.reject(refused(403, "COMMUNITY_MODULE_NOT_AVAILABLE"));
      return Promise.resolve([]);
    });
    await mount(<BrowseScreen />);
    expect(await screen.findByText("Shop isn't available in this community")).toBeTruthy();
    expect(screen.queryByText("No results")).toBeNull();
    expect(screen.queryByText("Something went wrong")).toBeNull();
  });
});

describe("Role limits on prices and discount codes", () => {
  const discount = { id: "d1", code: "SAVE10", status: "ACTIVE", discountType: "PERCENTAGE", discountValue: 10,
    currencyCode: "GBP", minimumOrderAmountMinor: null, endsAt: null, redemptionCount: 0, totalUsageLimit: null };
  const panel = (canManage: boolean) => mount(
    <SellerDiscountsPanel api={createShopApi(mockClient as never)} shopId="shop-1" discounts={[discount] as never}
      currency="GBP" supportedCurrencies={["GBP"]} onChange={jest.fn()} canManage={canManage} />);

  it("hides creating and pausing codes for roles without SHOP_ADMIN, keeping the list", async () => {
    await panel(false);
    expect(screen.getByText("SAVE10")).toBeTruthy();
    expect(screen.getByText(/Ask a shop admin/)).toBeTruthy();
    expect(screen.queryByLabelText("Create code")).toBeNull();
    expect(screen.queryByLabelText("Pause")).toBeNull();
  });

  it("keeps the form for shop admins and turns SELLER_PERMISSION_REQUIRED into guidance", async () => {
    await panel(true);
    expect(screen.getByLabelText("Create code")).toBeTruthy();
    mockClient.post.mockRejectedValue(refused(403, "SELLER_PERMISSION_REQUIRED"));
    await fireEvent.changeText(screen.getByPlaceholderText("Code (e.g. SAVE10)"), "save20");
    await fireEvent.changeText(screen.getByPlaceholderText("Percent off (e.g. 10)"), "20");
    await fireEvent.press(screen.getByLabelText("Create code"));
    await waitFor(() => expect(lastAlert("Could not create code")?.[1]).toMatch(/needs a shop admin/));
  });
});

describe("Product editor", () => {
  const variant = {
    id: "v1", label: "Default", sku: null, barcode: null, weightGrams: null, lengthMm: null, widthMm: null,
    heightMm: null, status: "ACTIVE", attributes: [], onHand: 3, available: 3,
    prices: [{ marketCountryId: "gb", amount: gbp(8500), compareAt: null }],
  };
  const product = (status: string) => ({
    id: "p1", shopId: "shop-1", categoryId: "c1", categoryName: "Clothing", name: "Habesha kemis", slug: "k",
    description: "Cotton", brand: null, condition: "NEW", attributes: {}, tags: [],
    media: [{ mediaId: "m1", url: "u", role: "PRODUCT", displayOrder: 0, altText: null }],
    marketCountryIds: ["gb"], variants: [variant], status, moderationRequired: true,
    publishedAt: status === "PUBLISHED" ? "2026-01-01T00:00:00Z" : null, updatedAt: null, publishIssues: [],
  });
  const wire = (capabilities: string[], status = "PUBLISHED") => {
    mockParams = { shopId: "shop-1", productId: "p1" };
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/shop/seller/shops/shop-1/products/p1") return Promise.resolve(product(status));
      if (url === "/api/v1/shop/seller/shops/shop-1") {
        return Promise.resolve({ shop: { primaryMarketCountryId: "gb", status: "ACTIVE" }, capabilities });
      }
      if (url === "/api/v1/shop/markets/gb") return Promise.resolve(MARKET);
      if (url === "/api/v1/shop/categories/c1/attributes") return Promise.resolve([]);
      if (url.startsWith("/api/v1/shop/categories")) return Promise.resolve([{ id: "c1", name: "Clothing" }]);
      return Promise.resolve({});
    });
  };

  it("warns before a material edit of a live product, then shows the in-review status the backend returned", async () => {
    wire(["SHOP_ADMIN", "CATALOG_EDIT"]);
    mockClient.put.mockResolvedValue(product("PENDING_REVIEW"));
    await mount(<SellerProductEditorScreen />);
    await fireEvent.changeText(await screen.findByDisplayValue("Habesha kemis"), "Habesha kemis v2");
    await fireEvent.press(screen.getByLabelText("Save changes"));

    const [title, body, buttons] = lastAlert("Send back for review?")!;
    expect(title).toBe("Send back for review?");
    expect(body).toMatch(/name, description, photos/);
    expect(mockClient.put).not.toHaveBeenCalled();
    await pressAlertButton(buttons, "Save changes");

    await waitFor(() => expect(mockClient.put).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(lastAlert("Sent for review")?.[1])
      .toBe("Changes are being reviewed. The listing is hidden until approved."));
    expect(screen.getByText("In review")).toBeTruthy();
    expect(screen.getAllByText("pending review").length).toBeGreaterThan(0);
  });

  it("does not warn when only variants or prices change", async () => {
    wire(["SHOP_ADMIN", "CATALOG_EDIT"]);
    mockClient.put.mockResolvedValue(product("PUBLISHED"));
    await mount(<SellerProductEditorScreen />);
    await fireEvent.changeText(await screen.findByDisplayValue("85.00"), "90.00");
    await fireEvent.press(screen.getByLabelText("Save changes"));
    await waitFor(() => expect(mockClient.put).toHaveBeenCalledTimes(1));
    expect(alert.mock.calls.find((c) => c[0] === "Send back for review?")).toBeUndefined();
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it("locks prices and explains why for roles without SHOP_ADMIN", async () => {
    wire(["CATALOG_EDIT"]);
    await mount(<SellerProductEditorScreen />);
    const price = await screen.findByDisplayValue("85.00");
    expect(price.props.editable).toBe(false);
    expect(screen.getByText(/can't set prices or create discount codes/)).toBeTruthy();
    expect(screen.queryByText("+ Add variant")).toBeNull();
  });

  it("leaves prices editable for shop admins", async () => {
    wire(["SHOP_ADMIN"]);
    await mount(<SellerProductEditorScreen />);
    expect((await screen.findByDisplayValue("85.00")).props.editable).not.toBe(false);
    expect(screen.getByText("+ Add variant")).toBeTruthy();
  });

  it("shows the review note for a product that is already pending", async () => {
    wire(["SHOP_ADMIN"], "PENDING_REVIEW");
    await mount(<SellerProductEditorScreen />);
    expect(await screen.findByText("Changes are being reviewed. The listing is hidden until approved.")).toBeTruthy();
  });
});

describe("Seller product list", () => {
  it("marks products awaiting review as hidden", async () => {
    mockParams = { shopId: "shop-1" };
    mockClient.get.mockResolvedValue({
      items: [{ id: "p1", name: "Kemis", status: "PENDING_REVIEW", imageUrl: null, price: gbp(8500),
        stockOnHand: 1, stockAvailable: 1, updatedAt: null }],
      nextCursor: null,
    });
    await mount(<SellerProductsScreen />);
    expect(await screen.findByText("In review — hidden until approved")).toBeTruthy();
  });
});

describe("Shop settings re-review", () => {
  const detail = (status: string, name = "Tsion Crafts") => ({
    shop: { id: "shop-1", name, description: null, status, publishedAt: "2026-01-01T00:00:00Z", showOriginTown: false },
    seller: {}, logoUrl: null, coverUrl: null, gallery: [], policies: [], shippingProfile: null,
    role: "OWNER", capabilities: ["SHOP_ADMIN"], readiness: [],
  });

  it("warns before a live shop's name changes and shows the status that comes back", async () => {
    mockParams = { shopId: "shop-1" };
    mockClient.get.mockImplementation((url: string) =>
      Promise.resolve(url === "/api/v1/shop/seller/shops/shop-1" ? detail("ACTIVE") : []));
    mockClient.put.mockResolvedValue(detail("PENDING_REVIEW", "Tsion Studio"));
    await mount(<SellerShopSettingsScreen />);
    await fireEvent.changeText(await screen.findByDisplayValue("Tsion Crafts"), "Tsion Studio");
    await fireEvent.press(screen.getByLabelText("Save"));

    const [, body, buttons] = lastAlert("Send back for review?")!;
    expect(body).toMatch(/shop name, description or photos/);
    expect(mockClient.put).not.toHaveBeenCalled();
    await pressAlertButton(buttons, "Save changes");

    await waitFor(() => expect(lastAlert("Sent for review")?.[1])
      .toBe("Changes are being reviewed. The shop is hidden until approved."));
    expect(screen.getByText("Changes are being reviewed. The shop is hidden until approved.")).toBeTruthy();
  });
});
