/**
 * The ArifPay checkout WebView: our return page closes it and the backend is asked to
 * confirm; the provider's "success" redirect alone never shows a paid subscription. The page is
 * the one checkout handed off in memory, never one named in the route; only https loads in it.
 */
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import HostedCheckoutScreen from "@/app/(app)/billing/hosted/[paymentId]";
import { handOffPaymentPage, resetPaymentPagesForTests } from "@/shared/payments/payment-page-handoff";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
let mockParams: Record<string, string> = {};
const mockClient = { get: jest.fn(), post: jest.fn() };
let mockWebViewProps: {
  source: { uri: string };
  originWhitelist: string[];
  onShouldStartLoadWithRequest: (r: { url: string }) => boolean;
} | null = null;

jest.mock("@/global.css", () => ({}));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient }),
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

const RETURN = "https://api.diasporum.test/api/v1/billing/checkout/return";

function wrap() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}>
      <HostedCheckoutScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockWebViewProps = null;
  resetPaymentPagesForTests();
  // As checkout leaves it (handOffHostedCheckout): the route itself carries only the payment id.
  handOffPaymentPage("billing", "pay-1", { paymentUrl: "https://checkout.arifpay.net/S-1", paymentReturnUrlPrefix: RETURN });
  mockParams = { paymentId: "pay-1" };
});

describe("Hosted checkout screen", () => {
  it("lets the checkout page navigate and confirms with the backend on return", async () => {
    mockClient.post.mockResolvedValue({ paymentId: "pay-1", status: "SUCCEEDED", subscriptionId: "s" });
    await wrap();
    expect(screen.getByTestId("webview")).toBeTruthy();
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "https://checkout.arifpay.net/S-1/pay" }))
      .toBe(true);

    let allowed = true;
    await act(async () => {
      allowed = mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?paymentId=pay-1&result=success` });
    });
    expect(allowed).toBe(false);
    await waitFor(() => expect(screen.getByText("Payment received")).toBeTruthy());
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/me/billing/payments/pay-1/confirm", {}, {
      authenticated: true,
    });
  });

  it("does not claim success when the backend cannot confirm the payment", async () => {
    mockClient.post.mockResolvedValue({ paymentId: "pay-1", status: "FAILED", subscriptionId: null });
    await wrap();
    await act(async () => {
      mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?paymentId=pay-1&result=success` });
    });
    await waitFor(() => expect(screen.getByText("Payment didn't go through")).toBeTruthy());
  });

  it("opens wallet apps outside the WebView", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    await wrap();
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "telebirr://pay?id=1" })).toBe(false);
    expect(open).toHaveBeenCalledWith("telebirr://pay?id=1");
  });

  it("refuses a non-https checkout page", async () => {
    resetPaymentPagesForTests();
    handOffPaymentPage("billing", "pay-1", { paymentUrl: "http://checkout.evil.test", paymentReturnUrlPrefix: RETURN });
    await wrap();
    expect(screen.queryByTestId("webview")).toBeNull();
    expect(screen.getByText("Checkout unavailable")).toBeTruthy();
  });
});

describe("Where the Premium checkout page comes from", () => {
  const PAGE = "https://checkout.arifpay.net/S-1";
  const FAKE = "https://fake-arifpay.example/pay";

  beforeEach(() => resetPaymentPagesForTests());

  it("never loads a page named in the link", async () => {
    mockParams = { paymentId: "pay-1", url: FAKE, returnUrlPrefix: "https://fake-arifpay.example/" };
    await wrap();
    expect(screen.queryByTestId("webview")).toBeNull();
    expect(screen.getByText("Checkout unavailable")).toBeTruthy();
    await fireEvent.press(screen.getByText("Back to plans"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/billing/plans");
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it("opens the page checkout handed off, whatever the link says", async () => {
    handOffPaymentPage("billing", "pay-1", { paymentUrl: PAGE, paymentReturnUrlPrefix: RETURN });
    mockParams = { paymentId: "pay-1", url: FAKE };
    await wrap();
    expect(screen.getByTestId("webview")).toBeTruthy();
    expect(mockWebViewProps!.source).toEqual({ uri: PAGE });
  });

  it("refuses plain http pages inside the checkout but follows https across hosts", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    handOffPaymentPage("billing", "pay-1", { paymentUrl: PAGE, paymentReturnUrlPrefix: RETURN });
    mockParams = { paymentId: "pay-1", url: PAGE, returnUrlPrefix: RETURN };
    await wrap();
    expect(mockWebViewProps!.originWhitelist).not.toContain("http://*");
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "http://checkout.arifpay.net/S-1" })).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "https://acs.bank.example/3ds?tx=1" })).toBe(true);
    expect(mockClient.post).not.toHaveBeenCalled();
  });
});
