/**
 * ArifPay shop payments: the hosted page opens inside the app, our return page closes it, and the
 * order is fetched again (the backend asks ArifPay). The redirect alone never shows an order as paid.
 * The page comes from the server (handed off by the screen that received it, else fetched), never
 * from the route, and only https loads inside it.
 */
import React from "react";
import { Linking } from "react-native";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import ShopPayScreen from "@/app/(app)/shop/pay/[orderId]";
import CheckoutScreen from "@/features/shop/screens/checkout-screen";
import OrderDetailScreen from "@/features/shop/screens/order-detail-screen";
import { resetChosenMarketForTests } from "@/features/shop/services/market-preference";
import { openOrderPayment } from "@/features/shop/services/payment-session";
import {
  opensInAppPaymentPage,
  shopPaymentOutcome,
  shopPaymentRoute,
} from "@/features/shop/utils/hosted-checkout";
import { paymentMethodLabel, refundStatusLabel } from "@/features/shop/utils/payment-labels";
import { isPaymentReturnUrl, paymentReturnHint } from "@/shared/payments/hosted-payment";
import {
  handedOffPaymentPage,
  handOffPaymentPage,
  resetPaymentPagesForTests,
} from "@/shared/payments/payment-page-handoff";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: jest.fn(() => true) };
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockParams: Record<string, string> = {};
let mockWebViewProps: {
  source: { uri: string };
  originWhitelist: string[];
  onShouldStartLoadWithRequest: (r: { url: string }) => boolean;
} | null = null;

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
jest.mock("expo-router", () => {
  const ReactActual = jest.requireActual<typeof import("react")>("react");
  return {
    useRouter: () => mockRouter,
    router: mockRouter,
    useLocalSearchParams: () => mockParams,
    usePathname: () => "/shop/checkout",
    useFocusEffect: (effect: () => void) => ReactActual.useEffect(effect, [effect]),
  };
});
jest.mock("@/core/session/session-provider", () => {
  const session = { me: { id: "me" }, activeCommunityId: "community-1", profile: { currentCountryId: "et", displayName: "Abebe" } };
  return { useSession: () => ({ apiClient: mockClient, session }) };
});
jest.mock("@/features/shop/services/payment-session", () => ({ openOrderPayment: jest.fn() }));
jest.mock("react-native-webview", () => {
  const { View } = jest.requireActual("react-native");
  return {
    WebView: (props: never) => {
      mockWebViewProps = props;
      return <View testID="webview" />;
    },
  };
});

const RETURN = "https://api.diasporum.test/api/v1/shop/checkout/return";
const PAGE = "https://checkout.arifpay.net/SS-1";
const etb = (amountMinor: number) => ({ amountMinor, currencyCode: "ETB", exponent: 2 });
const order = (status: string, extra: Record<string, unknown> = {}) => ({
  id: "o1", orderNumber: "DS-1", status,
  totals: { subtotal: etb(3000), discount: etb(0), shipping: etb(500), tax: etb(0), total: etb(3500) },
  placedAt: null, createdAt: "2026-12-15T10:00:00Z",
  paymentStatus: status === "PAYMENT_PENDING" ? "CREATED" : "SUCCEEDED", paymentFailure: null,
  paymentUrl: status === "PAYMENT_PENDING" ? PAGE : null, shippingAddress: null, sellerOrders: [],
  paymentProvider: "ARIFPAY", paymentReturnUrlPrefix: RETURN, ...extra,
});

function mount(element: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      {element}
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  resetChosenMarketForTests();
  mockWebViewProps = null;
  resetPaymentPagesForTests();
  // As checkout leaves it when the order is placed: the route itself carries only the order id.
  handOffPaymentPage("shop", "o1", { paymentUrl: PAGE, paymentReturnUrlPrefix: RETURN });
  mockParams = { orderId: "o1" };
});

describe("ArifPay shop payment helpers", () => {
  it("opens only ArifPay pages inside the app", () => {
    expect(opensInAppPaymentPage("ARIFPAY")).toBe(true);
    expect(opensInAppPaymentPage("STRIPE")).toBe(false);
    expect(opensInAppPaymentPage(null)).toBe(false);
  });

  it("builds the payment screen route from the order id only", () => {
    expect(shopPaymentRoute("o1")).toBe("/(app)/shop/pay/o1");
    expect(shopPaymentRoute("a/b")).toBe("/(app)/shop/pay/a%2Fb");
  });

  it("recognises the shop return page even without the prefix", () => {
    expect(isPaymentReturnUrl(`${RETURN}?result=success&orderId=o1`)).toBe(true);
    expect(isPaymentReturnUrl(PAGE)).toBe(false);
    expect(paymentReturnHint(`${RETURN}?result=error&orderId=o1`)).toBe("error");
  });

  it("decides what to tell the buyer from the server's order, not the redirect", () => {
    expect(shopPaymentOutcome({ status: "PLACED", paymentStatus: "SUCCEEDED" }, "cancelled")).toBe("paid");
    expect(shopPaymentOutcome({ status: "PAYMENT_PENDING", paymentStatus: "CREATED" }, "success")).toBe("processing");
    expect(shopPaymentOutcome({ status: "PAYMENT_PENDING", paymentStatus: "CREATED" }, "error")).toBe("notCompleted");
    expect(shopPaymentOutcome({ status: "PAYMENT_FAILED", paymentStatus: "FAILED" }, "success")).toBe("closed");
  });

  it("labels refunds that are still on their way and the ArifPay method", () => {
    expect(refundStatusLabel("PENDING")).toBe("Being processed");
    expect(refundStatusLabel("SUCCEEDED")).toBe("Refunded");
    expect(refundStatusLabel("WHATEVER")).toBeUndefined();
    expect(paymentMethodLabel("ARIFPAY")).toBe("ArifPay (telebirr, CBE Birr or card)");
  });
});

describe("Shop ArifPay payment screen", () => {
  it("confirms with the backend on return and shows the order as paid only when the server says so", async () => {
    mockClient.get.mockResolvedValueOnce(order("PAYMENT_PENDING")).mockResolvedValueOnce(order("PLACED"));
    await mount(<ShopPayScreen />);
    expect(screen.getByTestId("webview")).toBeTruthy();
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${PAGE}/pay` })).toBe(true);

    let allowed = true;
    await act(async () => {
      allowed = mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?result=success&orderId=o1` });
    });
    expect(allowed).toBe(false);
    await waitFor(() => expect(screen.getByText("Order confirmed")).toBeTruthy(), { timeout: 8000 });
    expect(mockClient.get).toHaveBeenCalledWith("/api/v1/shop/me/orders/o1", { authenticated: true });
    await fireEvent.press(screen.getByText("View order"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/shop/orders/o1");
  }, 15000);

  it("says the payment is processing when ArifPay hasn't confirmed it yet", async () => {
    // Fake timers: the screen re-checks the order every 2 s, and real waits
    // made this test flaky when the whole suite runs in parallel.
    jest.useFakeTimers();
    try {
      mockClient.get.mockResolvedValue(order("PAYMENT_PENDING"));
      await mount(<ShopPayScreen />);
      await act(async () => {
        mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?result=success&orderId=o1` });
      });
      for (let i = 0; i < 4; i++) {
        await act(async () => {
          await jest.advanceTimersByTimeAsync(2000);
        });
      }
      await waitFor(() => expect(screen.getByText("Payment processing")).toBeTruthy());
      expect(mockClient.get).toHaveBeenCalledTimes(5);
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not claim payment when the buyer left without paying", async () => {
    mockClient.get.mockResolvedValue(order("PAYMENT_PENDING"));
    await mount(<ShopPayScreen />);
    await act(async () => {
      mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?result=cancelled&orderId=o1` });
    });
    await waitFor(() => expect(screen.getByText("Payment not completed")).toBeTruthy());
    expect(mockClient.get).toHaveBeenCalledTimes(1);
  });

  it("says when the payment didn't go through", async () => {
    mockClient.get.mockResolvedValue(order("PAYMENT_PENDING"));
    await mount(<ShopPayScreen />);
    await act(async () => {
      mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?result=error&orderId=o1` });
    });
    await waitFor(() => expect(screen.getByText("Payment didn't go through")).toBeTruthy());
  });

  it("says when the order closed meanwhile", async () => {
    mockClient.get.mockResolvedValue(order("PAYMENT_FAILED"));
    await mount(<ShopPayScreen />);
    await act(async () => {
      mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?result=success&orderId=o1` });
    });
    await waitFor(() => expect(screen.getByText("Order closed")).toBeTruthy());
    await fireEvent.press(screen.getByText("Back to shop"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/shop");
  });

  it("checks the order when the buyer closes the page", async () => {
    mockClient.get.mockResolvedValue(order("PLACED"));
    await mount(<ShopPayScreen />);
    await fireEvent.press(screen.getByLabelText("Close checkout"));
    await waitFor(() => expect(screen.getByText("Order confirmed")).toBeTruthy());
  });

  it("shows a friendly message when the order can't be checked", async () => {
    mockClient.get.mockRejectedValue(new Error("offline"));
    await mount(<ShopPayScreen />);
    await act(async () => {
      mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?result=cancelled&orderId=o1` });
    });
    await waitFor(() => expect(screen.getByText("We couldn't check your payment yet")).toBeTruthy());
  });

  it("opens wallet apps outside the page", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    await mount(<ShopPayScreen />);
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "telebirr://pay?id=1" })).toBe(false);
    expect(open).toHaveBeenCalledWith("telebirr://pay?id=1");
  });

  it("refuses a non-https page, even from the server", async () => {
    resetPaymentPagesForTests();
    handOffPaymentPage("shop", "o1", { paymentUrl: "http://checkout.evil.test", paymentReturnUrlPrefix: RETURN });
    mockClient.get.mockResolvedValue(order("PAYMENT_PENDING", { paymentUrl: "http://checkout.evil.test" }));
    await mount(<ShopPayScreen />);
    expect(await screen.findByText("Checkout unavailable")).toBeTruthy();
    expect(screen.queryByTestId("webview")).toBeNull();
  });
});

describe("Where the shop payment page comes from", () => {
  const FAKE = "https://fake-arifpay.example/pay";

  // Opened from a link, or after the app restarted: nothing was handed off.
  beforeEach(() => resetPaymentPagesForTests());

  it("loads the order's page from the server, never a page named in the link", async () => {
    mockParams = { orderId: "o1", url: FAKE, returnUrlPrefix: "https://fake-arifpay.example/" };
    mockClient.get.mockResolvedValue(order("PAYMENT_PENDING"));
    await mount(<ShopPayScreen />);
    await waitFor(() => expect(screen.getByTestId("webview")).toBeTruthy());
    expect(mockWebViewProps!.source).toEqual({ uri: PAGE });
    expect(mockClient.get).toHaveBeenCalledWith("/api/v1/shop/me/orders/o1", { authenticated: true });
  });

  it("says checkout is unavailable when the server has no page for the order, whatever the link says", async () => {
    mockParams = { orderId: "o1", url: FAKE };
    mockClient.get.mockResolvedValue(order("PLACED"));
    await mount(<ShopPayScreen />);
    expect(await screen.findByText("Checkout unavailable")).toBeTruthy();
    expect(screen.queryByTestId("webview")).toBeNull();
    await fireEvent.press(screen.getByText("View order"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/shop/orders/o1");
  });

  it("sends the buyer back to the order when the page can't be fetched", async () => {
    mockParams = { orderId: "o1", url: FAKE };
    mockClient.get.mockRejectedValue(new Error("offline"));
    await mount(<ShopPayScreen />);
    expect(await screen.findByText("Checkout unavailable")).toBeTruthy();
    expect(screen.queryByTestId("webview")).toBeNull();
  });

  it("refuses plain http pages inside the checkout but follows https across hosts", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    mockClient.get.mockResolvedValue(order("PAYMENT_PENDING"));
    await mount(<ShopPayScreen />);
    await waitFor(() => expect(screen.getByTestId("webview")).toBeTruthy());
    expect(mockWebViewProps!.originWhitelist).not.toContain("http://*");
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "http://checkout.arifpay.net/SS-1" })).toBe(false);
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "http://fake-arifpay.example/pay" })).toBe(false);
    expect(open).not.toHaveBeenCalled();
    // Providers and banks' 3-D Secure pages redirect across hosts.
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "https://acs.bank.example/3ds?tx=1" })).toBe(true);
    expect(screen.queryByText("Checking your payment…")).toBeNull();
  });
});

describe("Opening the ArifPay page", () => {
  const MARKET = { countryId: "et", countryName: "Ethiopia", iso2: "ET", flagEmoji: null, defaultCurrency: "ETB", marketStatus: "ACTIVE" };
  const quote = {
    checkoutSessionId: "q1", groups: [{ shopId: "s1", shopName: "Addis Crafts", items: [], shippingOptions: [], selectedOptionKey: null }],
    blockingIssues: [], canPlaceOrder: true, payerCountry: "ET",
    paymentMethods: [{ optionKey: "k-ap", paymentMethod: "ARIFPAY", providerKey: "ARIFPAY" }],
    totals: { subtotal: etb(3000), discount: etb(0), shipping: etb(500), tax: etb(0), total: etb(3500) },
  };

  it("checkout opens ArifPay inside the app instead of the browser", async () => {
    mockParams = { market: "et" };
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
      if (url.startsWith("/api/v1/taxonomy/countries")) return Promise.resolve({ items: [] });
      if (url === "/api/v1/shop/me/addresses") return Promise.resolve([{ id: "a1", formatted: "9 Piassa" }]);
      return Promise.resolve({ items: [] });
    });
    mockClient.post.mockImplementation((url: string) => Promise.resolve(url === "/api/v1/shop/me/checkout/quote" ? quote
      : { orderId: "o1", orderNumber: "DS-1", status: "PAYMENT_PENDING", paymentStatus: "CREATED", paymentUrl: PAGE,
        paymentProvider: "ARIFPAY", paymentReturnUrlPrefix: RETURN }));
    resetPaymentPagesForTests();
    await mount(<CheckoutScreen />);
    await fireEvent.press(await screen.findByLabelText(/^Pay /));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/shop/pay/o1"));
    expect(handedOffPaymentPage("shop", "o1")).toEqual({ url: PAGE, returnUrlPrefix: RETURN });
    expect(openOrderPayment).not.toHaveBeenCalled();
  });

  it("the order's Complete payment button opens the ArifPay page in the app", async () => {
    mockParams = { id: "o1" };
    mockClient.get.mockResolvedValue(order("PAYMENT_PENDING"));
    resetPaymentPagesForTests();
    await mount(<OrderDetailScreen />);
    await fireEvent.press(await screen.findByText("Complete payment"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/shop/pay/o1");
    expect(handedOffPaymentPage("shop", "o1")).toEqual({ url: PAGE, returnUrlPrefix: RETURN });
    expect(openOrderPayment).not.toHaveBeenCalled();
  });

  it("opens the page checkout handed off, by order id only, without asking the server again", async () => {
    resetPaymentPagesForTests();
    mockParams = { market: "et" };
    mockClient.get.mockImplementation((url: string) => {
      if (url === "/api/v1/shop/markets") return Promise.resolve([MARKET]);
      if (url.startsWith("/api/v1/taxonomy/countries")) return Promise.resolve({ items: [] });
      if (url === "/api/v1/shop/me/addresses") return Promise.resolve([{ id: "a1", formatted: "9 Piassa" }]);
      return Promise.resolve({ items: [] });
    });
    mockClient.post.mockImplementation((url: string) => Promise.resolve(url === "/api/v1/shop/me/checkout/quote" ? quote
      : { orderId: "o1", orderNumber: "DS-1", status: "PAYMENT_PENDING", paymentStatus: "CREATED", paymentUrl: PAGE,
        paymentProvider: "ARIFPAY", paymentReturnUrlPrefix: RETURN }));
    await mount(<CheckoutScreen />);
    await fireEvent.press(await screen.findByLabelText(/^Pay /));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/shop/pay/o1"));
    await cleanup();

    // Whatever else a link might add to the route is ignored.
    mockParams = { orderId: "o1", url: "https://fake-arifpay.example/pay" };
    mockClient.get.mockClear();
    await mount(<ShopPayScreen />);
    expect(screen.getByTestId("webview")).toBeTruthy();
    expect(mockWebViewProps!.source).toEqual({ uri: PAGE });
    expect(mockClient.get).not.toHaveBeenCalled();
  });

  it("shows a refund that is still being sent as being processed", async () => {
    mockParams = { id: "o1" };
    mockClient.get.mockResolvedValue(order("CANCELLED", {
      paymentStatus: "REFUNDED",
      sellerOrders: [{
        id: "so1", sellerOrderNumber: "DS-1-1", shopId: "s1", shopName: "Addis Crafts", shopLogoMediaId: null,
        shopLogoUrl: null, status: "CANCELLED", items: [], subtotal: etb(3000), discount: etb(0), shipping: etb(500),
        tax: etb(0), total: etb(3500), shippingMethodName: "Courier", shipments: [], returns: [],
        refunds: [{ id: "r1", amount: etb(3500), status: "PENDING", reason: null, createdAt: "2026-12-15T10:00:00Z" }],
        canRequestReturn: false, canReviewShop: false, shopReviewed: false, sellerUserId: null,
        sellerBusinessAccountId: null, createdAt: "2026-12-15T10:00:00Z",
      }],
    }));
    await mount(<OrderDetailScreen />);
    expect(await screen.findByText("Being processed")).toBeTruthy();
  });
});

describe("Back on the order from a payment redirect", () => {
  it("does not say the payment was received on the link's word", async () => {
    // diasporummobile://shop/orders/o1?payment=success can be opened by anyone; the server says unpaid.
    mockParams = { id: "o1", payment: "success" };
    mockClient.get.mockResolvedValue(order("PAYMENT_PENDING"));
    await mount(<OrderDetailScreen />);

    expect(await screen.findByText("Checking your payment…")).toBeTruthy();
    expect(screen.queryByText(/Payment received/)).toBeNull();
  });
});
