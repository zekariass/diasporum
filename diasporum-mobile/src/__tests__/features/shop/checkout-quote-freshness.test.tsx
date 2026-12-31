/**
 * Checkout "Pay" acts only on a quote built from what the buyer sees: never while the order is
 * being priced again, never with recipient/phone edits that haven't been priced yet (typing is
 * priced after a pause, so Pay never depends on the field being left), and never with an answer
 * from a quote request that a newer one replaced.
 */
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import CheckoutScreen from "@/features/shop/screens/checkout-screen";
import { resetChosenMarketForTests } from "@/features/shop/services/market-preference";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "key-1" }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(), WebBrowserPresentationStyle: { AUTOMATIC: "automatic" } }));
jest.mock("expo-linking", () => ({ openURL: jest.fn() }));
jest.mock("@react-native-community/datetimepicker", () => ({ __esModule: true, default: () => null }));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  router: mockRouter,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/shop/checkout",
}));
jest.mock("@/core/session/session-provider", () => {
  const session = { me: { id: "me" }, activeCommunityId: "community-1", profile: { currentCountryId: "et", displayName: "Abebe" } };
  return { useSession: () => ({ apiClient: mockClient, session }) };
});
jest.mock("@/features/shop/services/payment-session", () => ({ openOrderPayment: jest.fn(async () => null) }));

const QUOTE_URL = "/api/v1/shop/me/checkout/quote";
const MARKET = { countryId: "et", countryName: "Ethiopia", iso2: "ET", flagEmoji: null, defaultCurrency: "ETB", marketStatus: "ACTIVE" };
const etb = (amountMinor: number) => ({ amountMinor, currencyCode: "ETB", exponent: 2 });
const quote = (sessionId: string, totalMinor: number) => ({
  checkoutSessionId: sessionId,
  groups: [{ shopId: "s1", shopName: "Addis Crafts", items: [], shippingOptions: [], selectedOptionKey: null }],
  blockingIssues: [], canPlaceOrder: true, payerCountry: "ET",
  paymentMethods: [{ optionKey: "k-card", paymentMethod: "CARD", providerKey: "STRIPE" }],
  totals: { subtotal: etb(totalMinor), discount: etb(0), shipping: etb(0), tax: etb(0), total: etb(totalMinor) },
});

interface Pending { body: Record<string, unknown>; resolve: (value: unknown) => void }
let pending: Pending[] = [];

const quoteCalls = () => mockClient.post.mock.calls.filter(([url]) => url === QUOTE_URL);
const placeCalls = () => mockClient.post.mock.calls.filter(([url]) => String(url).endsWith("/place"));
const payButton = () => screen.getByLabelText(/^Pay /);

function mount() {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <CheckoutScreen />
    </SafeAreaProvider>,
  );
}

/** Answers the quote request `index` (0 = first) with `value`. */
async function answer(index: number, value: unknown) {
  await waitFor(() => expect(pending.length).toBeGreaterThan(index));
  await act(async () => {
    pending[index].resolve(value);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  resetChosenMarketForTests();
  pending = [];
  mockParams = { market: "et" };
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
    if (url.startsWith("/api/v1/taxonomy/countries")) return Promise.resolve({ items: [] });
    if (url === "/api/v1/shop/me/addresses") {
      return Promise.resolve([{ id: "a1", formatted: "9 Piassa" }, { id: "a2", formatted: "2 Bole Road" }]);
    }
    return Promise.resolve({ items: [] });
  });
  mockClient.post.mockImplementation((url: string, body: Record<string, unknown>) => {
    if (url === QUOTE_URL) {
      return new Promise((resolve) => {
        pending.push({ body, resolve });
      });
    }
    return Promise.resolve({ orderId: "o1", orderNumber: "DS-1", status: "PAYMENT_PENDING", paymentStatus: null,
      paymentUrl: null, paymentProvider: "STRIPE", paymentReturnUrlPrefix: null });
  });
});

describe("Checkout Pay and the quote it pays", () => {
  it("doesn't pay the old quote for a phone typed without leaving the field, and prices it after a pause", async () => {
    await mount();
    await answer(0, quote("q1", 3500));
    await waitFor(() => expect(payButton()).toBeEnabled());

    await fireEvent.changeText(screen.getByLabelText("Phone number"), "+251 911 234 567");
    // The keyboard is still up: the field was never left, so there was no endEditing.
    expect(payButton()).toBeDisabled();
    await fireEvent.press(payButton());
    expect(placeCalls()).toHaveLength(0);

    // Priced again after a pause in typing, with the new phone.
    await waitFor(() => expect(quoteCalls()).toHaveLength(2), { timeout: 3000 });
    expect(pending[1].body).toMatchObject({ phone: "+251911234567", shippingAddressId: "a1" });
    await answer(1, quote("q2", 3600));

    await waitFor(() => expect(payButton()).toBeEnabled());
    await fireEvent.press(payButton());
    await waitFor(() => expect(placeCalls()).toHaveLength(1));
    expect(placeCalls()[0][0]).toBe("/api/v1/shop/me/checkout/q2/place");
  });

  it("prices a recipient name typed without leaving the field", async () => {
    await mount();
    await answer(0, quote("q1", 3500));

    await fireEvent.changeText(screen.getByLabelText("Recipient name"), "Abebe Kebede");
    expect(payButton()).toBeDisabled();
    await waitFor(() => expect(quoteCalls()).toHaveLength(2), { timeout: 3000 });
    expect(pending[1].body).toMatchObject({ recipientName: "Abebe Kebede" });
  });

  it("prices a field at once when it is left, and only once", async () => {
    await mount();
    await answer(0, quote("q1", 3500));

    await fireEvent.changeText(screen.getByLabelText("Phone number"), "+251 911 234 567");
    await fireEvent(screen.getByLabelText("Phone number"), "endEditing");
    expect(quoteCalls()).toHaveLength(2);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1200));
    });
    expect(quoteCalls()).toHaveLength(2);
  });

  it("holds Pay while the order is priced again", async () => {
    await mount();
    await answer(0, quote("q1", 3500));
    await waitFor(() => expect(payButton()).toBeEnabled());

    await fireEvent.press(screen.getByText("2 Bole Road"));
    await waitFor(() => expect(quoteCalls()).toHaveLength(2));
    // Whatever is on screen now belongs to the old address.
    const stale = screen.queryByLabelText(/^Pay /);
    if (stale) {
      expect(stale).toBeDisabled();
      await fireEvent.press(stale);
    }
    expect(placeCalls()).toHaveLength(0);

    await answer(1, quote("q2", 4200));
    await waitFor(() => expect(payButton()).toBeEnabled());
    await fireEvent.press(payButton());
    await waitFor(() => expect(placeCalls()).toHaveLength(1));
    expect(placeCalls()[0][0]).toBe("/api/v1/shop/me/checkout/q2/place");
  });

  it("ignores a quote answer that arrives after the answer to a newer request", async () => {
    await mount();
    await waitFor(() => expect(pending).toHaveLength(1));
    await fireEvent.press(screen.getByText("2 Bole Road"));
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(pending[1].body).toMatchObject({ shippingAddressId: "a2" });

    // The newer request (address a2) answers first, then the older one (a1).
    await answer(1, quote("q-a2", 4200));
    await answer(0, quote("q-a1", 3500));

    await waitFor(() => expect(payButton()).toBeEnabled());
    expect(payButton().props.accessibilityLabel).toMatch(/42\.00/);
    await fireEvent.press(payButton());
    await waitFor(() => expect(placeCalls()).toHaveLength(1));
    expect(placeCalls()[0][0]).toBe("/api/v1/shop/me/checkout/q-a2/place");
  });
});
