/** Manual transfer: what the member enters, and what each answer of the automatic check shows. */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { ApiError } from "@/core/api/api-error";
import { ManualTransfer } from "@/features/billing/components/manual-transfer";
import type { TransferView } from "@/features/billing/types/billing-types";
import { payerDetailFor, payerDetailValid, transferStage } from "@/features/billing/utils/transfer";

const mockClient = { get: jest.fn(), post: jest.fn() };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image-picker", () => ({}));
jest.mock("@/shared/services/media-upload", () => ({ uploadMedia: jest.fn() }));
jest.mock("@/core/session/session-provider", () => ({ useSession: () => ({ apiClient: mockClient }) }));

const view = (over: Partial<TransferView> = {}): TransferView => ({
  paymentId: "p1",
  status: "PENDING",
  amount: 300,
  currencyCode: "ETB",
  paymentReference: "DSP-ABC",
  accounts: [
    { bank: "CBE", bankName: "Commercial Bank of Ethiopia", accountName: "Diasporum", accountNumber: "1000123456789" },
    { bank: "TELEBIRR", bankName: "telebirr", accountName: "Diasporum", accountNumber: "0911000000" },
  ],
  proof: null,
  ...over,
});
const proof = (over: Partial<NonNullable<TransferView["proof"]>>) => ({
  status: "PENDING",
  check: null,
  bank: "TELEBIRR",
  reference: "OLD-1",
  rejectionReason: null,
  ...over,
});

const onDone = jest.fn();
const mount = () => render(<ManualTransfer paymentId="p1" paidBody="Your Premium is active." doneLabel="Done" onDone={onDone} />);
const send = async (reference: string) => {
  await fireEvent.changeText(await screen.findByLabelText("Transaction reference"), reference);
  await fireEvent.press(screen.getByLabelText("Check my transfer"));
};

beforeEach(() => {
  jest.clearAllMocks();
  mockClient.get.mockResolvedValue(view());
});

describe("ManualTransfer", () => {
  it("sends the chosen account, the reference and the payer's digits, then shows the payment is confirmed", async () => {
    mockClient.post.mockResolvedValue({ id: "pf", status: "VERIFIED", check: "VERIFIED" });
    await mount();

    await fireEvent.changeText(await screen.findByLabelText("Last 8 digits of the account you paid from"), "123");
    await send(" FT123 ");
    expect(await screen.findByText("Enter the last 8 digits.")).toBeTruthy();
    expect(mockClient.post).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText("Last 8 digits of the account you paid from"), "12345678");
    await fireEvent.press(screen.getByLabelText("Check my transfer"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/me/billing/payments/p1/proofs",
        { proofReference: "FT123", mediaObjectId: undefined, bank: "CBE", payerDetail: "12345678" },
        expect.objectContaining({ authenticated: true }),
      ),
    );
    expect(await screen.findByText("Your Premium is active.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Done"));
    expect(onDone).toHaveBeenCalled();
  });

  it("asks for nothing more than the reference when the bank needs no more", async () => {
    await mount();
    await fireEvent.press(await screen.findByLabelText("telebirr, 0911000000, Diasporum"));
    expect(screen.queryByLabelText(/digits of the account you paid from/)).toBeNull();
    await send("  ");
    expect(await screen.findByText("Enter the reference from your receipt.")).toBeTruthy();
  });

  it.each([
    ["NOT_FOUND", "We can't find this transfer yet"],
    ["MISMATCH", "This receipt doesn't match"],
    ["REFERENCE_USED", "This receipt was already used"],
  ])("lets the member correct the reference after %s", async (check, title) => {
    mockClient.post.mockResolvedValue({ id: "pf", status: "PENDING", check });
    await mount();
    await send("FT123");
    expect(await screen.findByText(title)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Change the reference"));
    expect((await screen.findByLabelText("Transaction reference")).props.value).toBe("FT123");
  });

  it("leaves an unclear answer to the team", async () => {
    mockClient.post.mockResolvedValue({ id: "pf", status: "PENDING", check: "UNAVAILABLE" });
    await mount();
    await send("FT123");
    expect(await screen.findByText("We're checking your transfer")).toBeTruthy();
    expect(screen.queryByLabelText("Change the reference")).toBeNull();
  });

  it("picks up where the transfer stands, including a rejection", async () => {
    mockClient.get.mockResolvedValue(view({ status: "SUCCEEDED" }));
    const paid = await mount();
    expect(await screen.findByText("Payment confirmed")).toBeTruthy();
    await paid.unmount();

    mockClient.get.mockResolvedValue(view({ proof: proof({ status: "REJECTED", rejectionReason: "Unreadable" }) }));
    await mount();
    expect(await screen.findByText("Your last reference wasn't accepted: Unreadable")).toBeTruthy();
    expect(screen.getByLabelText("Transaction reference").props.value).toBe("OLD-1");
  });

  it("shows the confirmation when the payment was settled meanwhile", async () => {
    mockClient.get.mockResolvedValueOnce(view()).mockResolvedValueOnce(view({ status: "SUCCEEDED" }));
    mockClient.post.mockRejectedValue(new ApiError({ code: "CONFLICT", httpStatus: 409, backendCode: "BILLING_PAYMENT_NOT_PENDING" }));
    await mount();
    await send("FT123");
    expect(await screen.findByText("Payment confirmed")).toBeTruthy();
  });

  it("takes no reference while there is no account to pay into", async () => {
    mockClient.get.mockResolvedValue(view({ accounts: [] }));
    await mount();
    expect(await screen.findByText(/No account is set up for transfers/)).toBeTruthy();
    await send("FT123");
    expect(mockClient.post).not.toHaveBeenCalled();
  });
});

describe("transfer helpers", () => {
  it("knows what each bank needs", () => {
    expect(payerDetailFor("CBE")).toEqual({ kind: "account", digits: 8 });
    expect(payerDetailFor("DASHEN")).toBeNull();
    expect(payerDetailValid({ kind: "account", digits: 5 }, "")).toBe(true);
    expect(payerDetailValid({ kind: "phone" }, "")).toBe(false);
    expect(payerDetailValid({ kind: "phone" }, "0911 22 33 44")).toBe(true);
  });

  it("only calls a payment paid when the server settled it", () => {
    expect(transferStage("SUCCEEDED", null)).toBe("paid");
    expect(transferStage("PENDING", proof({ check: "VERIFIED" }))).toBe("checking");
    expect(transferStage("PENDING", proof({ status: "REJECTED" }))).toBe("form");
  });
});
