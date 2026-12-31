/**
 * ArifPay ticket payment: our return page closes the WebView and the order is re-opened through
 * the backend, which confirms with the provider; the redirect alone never shows tickets. The page
 * comes from the server (handed off by checkout, else fetched), never from the route, and only
 * https loads inside it.
 */
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TicketHostedPaymentScreen from "@/app/(app)/events/pay/[orderId]";
import {
  isPaymentOrderId,
  isPaymentReturnUrl,
  opensOutsidePaymentWebView,
  paymentNavigation,
  paymentOriginWhitelist,
  paymentReturnHint,
  safePaymentUrl,
} from "@/shared/payments/hosted-payment";
import {
  handedOffPaymentPage,
  handOffPaymentPage,
  resetPaymentPagesForTests,
} from "@/shared/payments/payment-page-handoff";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
let mockParams: Record<string, string> = {};
const mockClient = { get: jest.fn(), post: jest.fn() };
let mockWebViewProps: {
  source: { uri: string };
  originWhitelist: string[];
  onShouldStartLoadWithRequest: (r: { url: string }) => boolean;
} | null = null;

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  get router() {
    return mockRouter;
  },
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: null }),
}));
jest.mock("react-native-webview", () => {
  const { View } = jest.requireActual("react-native");
  return {
    WebView: (props: never) => {
      mockWebViewProps = props;
      return <View testID="webview" />;
    },
  };
});

const RETURN = "https://api.diasporum.test/api/v1/webhooks/ticket-payments/arifpay/return";
const order = (status: string) => ({ id: "order-1", status, tickets: null });

function wrap() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}>
      <TicketHostedPaymentScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockWebViewProps = null;
  resetPaymentPagesForTests();
  // As checkout leaves it: the route itself carries only the order id.
  handOffPaymentPage("ticket", "order-1", { paymentUrl: "https://checkout.arifpay.net/S-1", paymentReturnUrlPrefix: RETURN });
  mockParams = { orderId: "order-1" };
});

describe("hosted payment helpers", () => {
  it("recognises the ticket and billing return pages and only https links", () => {
    expect(isPaymentReturnUrl(`${RETURN}?orderId=order-1&result=success`, RETURN)).toBe(true);
    expect(isPaymentReturnUrl("https://x.test/api/v1/billing/checkout/return?result=error")).toBe(true);
    expect(isPaymentReturnUrl("https://checkout.arifpay.net/S-1")).toBe(false);
    expect(paymentReturnHint(`${RETURN}?result=cancelled`)).toBe("cancelled");
    expect(opensOutsidePaymentWebView("telebirr://pay?x=1")).toBe(true);
    expect(opensOutsidePaymentWebView("https://checkout.arifpay.net")).toBe(false);
    expect(safePaymentUrl("http://evil.test")).toBeNull();
  });

  it("loads only https in the payment page, hands wallet apps to the OS and refuses the rest", () => {
    expect(paymentNavigation("https://acs.bank.example/3ds")).toBe("load");
    expect(paymentNavigation("about:blank")).toBe("load");
    expect(paymentNavigation("http://checkout.arifpay.net/S-1")).toBe("refuse");
    expect(paymentNavigation("data:text/html,<h1>Pay</h1>")).toBe("refuse");
    expect(paymentNavigation("javascript:alert(1)")).toBe("refuse");
    expect(paymentNavigation("telebirr://pay?x=1")).toBe("external");
    expect(paymentNavigation(`${RETURN}?result=success`, RETURN)).toBe("return");
    expect(opensOutsidePaymentWebView("http://evil.test")).toBe(false);
  });

  it("whitelists https only, plus a plain-http return page the server named", () => {
    expect(paymentOriginWhitelist(RETURN)).toEqual(["https://*"]);
    expect(paymentOriginWhitelist(null)).toEqual(["https://*"]);
    expect(paymentOriginWhitelist("http://192.168.1.5:8080/api/v1/shop/checkout/return"))
      .toEqual(["https://*", "http://192.168.1.5:8080"]);
  });

  it("keeps only fresh https pages handed off, per kind of order", () => {
    handOffPaymentPage("ticket", "order-2", { paymentUrl: "http://evil.test", paymentReturnUrlPrefix: RETURN });
    expect(handedOffPaymentPage("ticket", "order-2")).toBeNull();
    expect(handedOffPaymentPage("shop", "order-1")).toBeNull();
    const now = Date.now();
    const clock = jest.spyOn(Date, "now").mockReturnValue(now + 3 * 60 * 1000);
    try {
      expect(handedOffPaymentPage("ticket", "order-1")).toBeNull();
    } finally {
      clock.mockRestore();
    }
  });

  it("accepts only order ids as the server issues them", () => {
    expect(isPaymentOrderId("6f1c2d4e-0b7a-4c43-9b1e-2a6f3d8e9c10")).toBe(true);
    expect(isPaymentOrderId("../../me/profile")).toBe(false);
    expect(isPaymentOrderId("")).toBe(false);
    expect(isPaymentOrderId(undefined)).toBe(false);
  });
});

describe("Ticket hosted payment screen", () => {
  it("confirms with the backend on return and shows tickets only when the server says PAID", async () => {
    mockClient.post
      .mockResolvedValueOnce(order("PAYMENT_PENDING"))
      .mockResolvedValueOnce(order("PAID"));
    await wrap();
    expect(screen.getByTestId("webview")).toBeTruthy();
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "https://checkout.arifpay.net/S-1/pay" })).toBe(true);

    let allowed = true;
    await act(async () => {
      allowed = mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?orderId=order-1&result=success` });
    });
    expect(allowed).toBe(false);
    await waitFor(() => expect(screen.getByText("You're going!")).toBeTruthy(), { timeout: 8000 });
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/ticket-orders/order-1/resume", undefined, {
      authenticated: true,
    });
  }, 15000);

  it("does not claim payment when the buyer left without paying", async () => {
    mockClient.post.mockResolvedValue(order("PAYMENT_PENDING"));
    await wrap();
    await act(async () => {
      mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?orderId=order-1&result=cancelled` });
    });
    await waitFor(() => expect(screen.getByText("Payment not completed")).toBeTruthy());
    expect(mockClient.post).toHaveBeenCalledTimes(1);
  });

  it("opens wallet apps outside the WebView", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    await wrap();
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "telebirr://pay?id=1" })).toBe(false);
    expect(open).toHaveBeenCalledWith("telebirr://pay?id=1");
  });

  it("refuses a non-https page, even from the server", async () => {
    resetPaymentPagesForTests();
    mockClient.get.mockResolvedValue({ id: "order-1", eventId: "e-1", status: "PAYMENT_PENDING", tickets: null,
      paymentUrl: "http://checkout.evil.test", paymentReturnUrlPrefix: RETURN });
    await wrap();
    expect(await screen.findByText("Checkout unavailable")).toBeTruthy();
    expect(screen.queryByTestId("webview")).toBeNull();
  });

  it("closes on a plain-http return page the server named (local development) and refuses other http", async () => {
    const LOCAL = "http://192.168.1.5:8080/api/v1/webhooks/ticket-payments/arifpay/return";
    handOffPaymentPage("ticket", "order-1", { paymentUrl: "https://checkout.arifpay.net/S-1", paymentReturnUrlPrefix: LOCAL });
    mockClient.post.mockResolvedValue(order("PAID"));
    await wrap();
    expect(mockWebViewProps!.originWhitelist).toEqual(["https://*", "http://192.168.1.5:8080"]);
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "http://192.168.1.5:8080/somewhere-else" })).toBe(false);
    expect(mockClient.post).not.toHaveBeenCalled();
    let allowed = true;
    await act(async () => {
      allowed = mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${LOCAL}?orderId=order-1&result=success` });
    });
    expect(allowed).toBe(false);
    await waitFor(() => expect(screen.getByText("You're going!")).toBeTruthy());
  });
});

describe("Where the ticket payment page comes from", () => {
  const PAGE = "https://checkout.arifpay.net/S-1";
  const FAKE = "https://fake-arifpay.example/pay";

  // Opened from a link, or after the app restarted: nothing was handed off.
  beforeEach(() => resetPaymentPagesForTests());
  const pending = (extra: Record<string, unknown> = {}) => ({
    id: "order-1", eventId: "e-1", status: "PAYMENT_PENDING", tickets: null,
    paymentProvider: "ARIFPAY", paymentUrl: PAGE, paymentReturnUrlPrefix: RETURN, ...extra,
  });

  it("loads the order's page from the server, never a page named in the link", async () => {
    mockParams = { orderId: "order-1", url: FAKE, returnUrlPrefix: "https://fake-arifpay.example/" };
    mockClient.get.mockResolvedValue(pending());
    await wrap();
    await waitFor(() => expect(screen.getByTestId("webview")).toBeTruthy());
    expect(mockWebViewProps!.source).toEqual({ uri: PAGE });
    expect(mockClient.get).toHaveBeenCalledWith("/api/v1/ticket-orders/order-1", { authenticated: true });
  });

  it("says checkout is unavailable when the server has no page for the order, whatever the link says", async () => {
    mockParams = { orderId: "order-1", url: FAKE };
    mockClient.get.mockResolvedValue(pending({ status: "PAID", paymentUrl: null, paymentReturnUrlPrefix: null }));
    await wrap();
    expect(await screen.findByText("Checkout unavailable")).toBeTruthy();
    expect(screen.queryByTestId("webview")).toBeNull();
    await fireEvent.press(screen.getByText("View order"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/events/orders/order-1");
  });

  it("sends the buyer back to the order when the page can't be fetched", async () => {
    mockParams = { orderId: "order-1", url: FAKE };
    mockClient.get.mockRejectedValue(new Error("offline"));
    await wrap();
    expect(await screen.findByText("Checkout unavailable")).toBeTruthy();
    expect(screen.queryByTestId("webview")).toBeNull();
  });

  it("refuses plain http pages inside the checkout but follows https across hosts", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    mockParams = { orderId: "order-1" };
    mockClient.get.mockResolvedValue(pending());
    await wrap();
    await waitFor(() => expect(screen.getByTestId("webview")).toBeTruthy());
    expect(mockWebViewProps!.originWhitelist).not.toContain("http://*");
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "http://checkout.arifpay.net/S-1" })).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "https://acs.bank.example/3ds?tx=1" })).toBe(true);
  });

  it("goes back to the event the server names, not one from the link", async () => {
    mockParams = { orderId: "order-1", eventId: "../../shop" };
    mockClient.get.mockResolvedValue(pending({ eventId: "e-9" }));
    mockClient.post.mockResolvedValue({ id: "order-1", eventId: "e-9", status: "EXPIRED", tickets: null });
    await wrap();
    await waitFor(() => expect(screen.getByTestId("webview")).toBeTruthy());
    await act(async () => {
      mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?orderId=order-1&result=cancelled` });
    });
    await fireEvent.press(await screen.findByText("Back to event"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/events/e-9");
  });
});
