/**
 * ArifPay ticket payment: our return page closes the WebView and the order is re-opened through
 * the backend, which confirms with the provider; the redirect alone never shows tickets.
 */
import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TicketHostedPaymentScreen from "@/app/(app)/events/pay/[orderId]";
import {
  isPaymentReturnUrl,
  opensOutsidePaymentWebView,
  paymentReturnHint,
  safePaymentUrl,
} from "@/shared/payments/hosted-payment";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
let mockParams: Record<string, string> = {};
const mockClient = { get: jest.fn(), post: jest.fn() };
let mockWebViewProps: { onShouldStartLoadWithRequest: (r: { url: string }) => boolean } | null = null;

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
  mockParams = { orderId: "order-1", url: "https://checkout.arifpay.net/S-1", returnUrlPrefix: RETURN, eventId: "e-1" };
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

  it("refuses a non-https payment link", async () => {
    mockParams = { orderId: "order-1", url: "http://checkout.evil.test" };
    await wrap();
    expect(screen.queryByTestId("webview")).toBeNull();
    expect(screen.getByText("Checkout unavailable")).toBeTruthy();
  });
});
