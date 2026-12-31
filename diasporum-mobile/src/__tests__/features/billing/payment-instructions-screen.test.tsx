/**
 * Premium bank transfer: the bank details, amount and payment reference shown are the ones the
 * server returned when checkout started, handed over in memory. A link can open this screen with
 * anything in its query, so nothing in the route is ever shown as payment details.
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import PaymentInstructionsScreen from "@/app/(app)/billing/payment/[paymentId]";
import type { CheckoutResult } from "@/features/billing/types/billing-types";
import { handOffPaymentInstructions } from "@/features/billing/utils/payment-instructions";
import { handOffServerData, resetPaymentPagesForTests } from "@/shared/payments/payment-page-handoff";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
let mockParams: Record<string, string> = {};
const mockClient = { get: jest.fn(), post: jest.fn() };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: false })),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock("@/shared/services/media-upload", () => ({ uploadMedia: jest.fn() }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient }),
}));

function result(over: Partial<CheckoutResult> = {}): CheckoutResult {
  return {
    orderId: "ord-1",
    paymentId: "pay-1",
    subscriptionId: null,
    providerKey: "BANK_TRANSFER",
    status: "PENDING",
    instructions: "Transfer ETB 499.00 to Diasporum, account 1000123",
    details: { paymentReference: "DSP-PAY-1", bankName: "Commercial Bank" },
    ...over,
  };
}

/** What a forged link would carry: someone else's account and reference. */
const FORGED = JSON.stringify(
  result({
    instructions: "Transfer ETB 9,999.00 to account 6666 at Evil Bank",
    details: { paymentReference: "EVIL-REF", iban: "XX00 EVIL 0000", amount: "9999" },
  }),
);

function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}>
      <PaymentInstructionsScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  resetPaymentPagesForTests();
  mockParams = { paymentId: "pay-1" };
});

describe("Premium bank-transfer instructions", () => {
  it("never shows bank details, an amount or a reference from the link", async () => {
    mockParams = { paymentId: "pay-1", result: FORGED };
    await mount();

    expect(screen.queryByText(/Evil Bank/)).toBeNull();
    expect(screen.queryByText("EVIL-REF")).toBeNull();
    expect(screen.queryByText("XX00 EVIL 0000")).toBeNull();
    expect(screen.queryByText("9999")).toBeNull();
    expect(screen.getByText("Transfer details unavailable")).toBeTruthy();
    // The way back, and the proof form for a transfer already made.
    expect(screen.getByLabelText("Back to subscription")).toBeTruthy();
    expect(screen.getByLabelText("Submit for verification")).toBeTruthy();
  });

  it("goes back to the subscription from the notice", async () => {
    await mount();
    await fireEvent.press(screen.getByLabelText("Back to subscription"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/billing");
  });

  it("shows the instructions checkout handed over, even when the link says otherwise", async () => {
    handOffPaymentInstructions(result());
    mockParams = { paymentId: "pay-1", result: FORGED };
    await mount();

    expect(screen.getByText("Transfer ETB 499.00 to Diasporum, account 1000123")).toBeTruthy();
    expect(screen.getByText("DSP-PAY-1")).toBeTruthy();
    expect(screen.queryByText("EVIL-REF")).toBeNull();
    expect(screen.queryByText("Transfer details unavailable")).toBeNull();
  });

  it("does not show another payment's instructions", async () => {
    handOffPaymentInstructions(result({ paymentId: "pay-2" }));
    await mount();

    expect(screen.queryByText("DSP-PAY-1")).toBeNull();
    expect(screen.getByText("Transfer details unavailable")).toBeTruthy();
  });

  it("does not show a hand-off of another kind for the same id", async () => {
    handOffServerData("adTransfer", "pay-1", result());
    await mount();
    expect(screen.queryByText("DSP-PAY-1")).toBeNull();
  });

  it("still takes the proof for the payment in the route", async () => {
    mockClient.post.mockResolvedValue({ id: "pf1", status: "PENDING" });
    await mount();

    await fireEvent.changeText(screen.getByLabelText("Transfer reference"), "TX-1");
    await fireEvent.press(screen.getByLabelText("Submit for verification"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/me/billing/payments/pay-1/proofs",
        { proofReference: "TX-1", mediaObjectId: undefined, notes: undefined },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText("Pending verification")).toBeTruthy();
  });
});

describe("handOffPaymentInstructions", () => {
  it("routes by payment id only", () => {
    expect(handOffPaymentInstructions(result())).toEqual({
      pathname: "/(app)/billing/payment/[paymentId]",
      params: { paymentId: "pay-1" },
    });
  });
});
