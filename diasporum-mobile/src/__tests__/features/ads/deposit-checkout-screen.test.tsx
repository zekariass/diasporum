/**
 * The ad-funds checkout WebView (ArifPay): the page is the one "Add funds" just received from the
 * server and handed off in memory, never one named in the route (any route can be opened by a
 * link). Only https loads inside it; our return page ends it and the backend is asked to confirm.
 */
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import DepositCheckoutScreen from "@/app/(app)/ads/funds/checkout";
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
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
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

const PAGE = "https://checkout.arifpay.net/S-1";
const FAKE = "https://fake-arifpay.example/pay";
const RETURN = "https://api.diasporum.test/api/v1/billing/checkout/return";

function wrap() {
  return render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <DepositCheckoutScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockWebViewProps = null;
  resetPaymentPagesForTests();
  mockParams = { paymentId: "p1" };
});

describe("Ad funds checkout page", () => {
  it("never loads a page named in the link", async () => {
    mockParams = { paymentId: "p1", url: FAKE, returnUrlPrefix: "https://fake-arifpay.example/" };
    await wrap();
    expect(screen.queryByTestId("webview")).toBeNull();
    expect(screen.getByText("Checkout unavailable")).toBeTruthy();
    await fireEvent.press(screen.getByText("Back to billing"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/ads/billing");
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it("opens the page Add funds handed off, whatever the link says", async () => {
    handOffPaymentPage("adDeposit", "p1", { paymentUrl: PAGE, paymentReturnUrlPrefix: RETURN });
    mockParams = { paymentId: "p1", url: FAKE };
    await wrap();
    expect(screen.getByTestId("webview")).toBeTruthy();
    expect(mockWebViewProps!.source).toEqual({ uri: PAGE });
  });

  it("refuses plain http pages inside the checkout but follows https across hosts", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    handOffPaymentPage("adDeposit", "p1", { paymentUrl: PAGE, paymentReturnUrlPrefix: RETURN });
    mockParams = { paymentId: "p1", url: PAGE, returnUrlPrefix: RETURN };
    await wrap();
    expect(mockWebViewProps!.originWhitelist).not.toContain("http://*");
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "http://checkout.arifpay.net/S-1" })).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "https://acs.bank.example/3ds?tx=1" })).toBe(true);
    expect(mockWebViewProps!.onShouldStartLoadWithRequest({ url: "telebirr://pay?id=1" })).toBe(false);
    expect(open).toHaveBeenCalledWith("telebirr://pay?id=1");
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it("ends on our return page and adds the funds only when the server confirms", async () => {
    handOffPaymentPage("adDeposit", "p1", { paymentUrl: PAGE, paymentReturnUrlPrefix: RETURN });
    mockClient.post.mockResolvedValue({ paymentId: "p1", status: "SUCCEEDED" });
    await wrap();
    let allowed = true;
    await act(async () => {
      allowed = mockWebViewProps!.onShouldStartLoadWithRequest({ url: `${RETURN}?paymentId=p1&result=success` });
    });
    expect(allowed).toBe(false);
    await waitFor(() => expect(screen.getByText("Funds added")).toBeTruthy());
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/me/billing/payments/p1/confirm", {}, { authenticated: true });
  });
});
