/**
 * Ticketing admin: allowed payout transitions, account detail rows, the
 * admin API paths, the platform-admin probe, and the console (approve a
 * requested payout, mark an approved one paid with a reference, verify /
 * reject payout accounts, admins-only state).
 */
import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import { probePlatformAdmin } from "@/core/admin/use-platform-admin";
import TicketingAdminScreen from "@/features/events/screens/ticketing-admin-screen";
import { createTicketingAdminApi } from "@/features/events/services/ticketing-admin-api";
import { accountDetailRows, payoutActions } from "@/features/events/utils/ticketing-admin";

jest.setTimeout(20000);

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-router", () => {
  const router = { push: jest.fn(), back: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: { me: { id: "admin" } } }),
}));

const AUTH = { authenticated: true };

const account = (over: Record<string, unknown> = {}) => ({
  id: "acc1",
  organiserUserId: "u1",
  businessAccountId: null,
  payoutMethod: "BANK_ACCOUNT",
  countryId: "gb",
  currencyCode: "GBP",
  accountHolderName: "Selam T",
  bankName: "Monzo",
  iban: null,
  accountNumber: "12345678",
  bankDetails: { sort_code: "123456" },
  mobileMoneyProvider: null,
  mobileMoneyPhone: null,
  otherDetails: null,
  verificationStatus: "VERIFIED",
  verificationNotes: null,
  isDefault: true,
  createdAt: "2026-05-01T10:00:00Z",
  ...over,
});

const payout = (over: Record<string, unknown> = {}) => ({
  id: "po1",
  eventId: "e1",
  payoutAccountId: "acc1",
  periodStart: "2026-05-01T00:00:00Z",
  periodEnd: "2026-06-01T00:00:00Z",
  grossRevenue: 100,
  totalPlatformFees: 5,
  totalRefundsDeducted: 15,
  netPayoutAmount: 80,
  currencyCode: "GBP",
  ticketsSoldCount: 8,
  ticketsRefundedCount: 1,
  status: "PENDING",
  transferReference: null,
  failureReason: null,
  createdAt: "2026-06-02T09:00:00Z",
  completedAt: null,
  ...over,
});

describe("ticketing admin helpers", () => {
  it("offers only the transitions the backend allows", () => {
    expect(payoutActions("PENDING")).toEqual(["approve", "hold", "reject"]);
    expect(payoutActions("ON_HOLD")).toEqual(["approve", "release", "reject"]);
    expect(payoutActions("PROCESSING")).toEqual(["complete", "fail"]);
    expect(payoutActions("COMPLETED")).toEqual([]);
  });

  it("lists clear account details for the transfer", () => {
    expect(accountDetailRows(account() as never)).toEqual([
      ["Account holder", "Selam T"],
      ["Method", "Bank account"],
      ["Currency", "GBP"],
      ["Bank", "Monzo"],
      ["Account number", "12345678"],
      ["Sort code", "123456"],
    ]);
  });

  it("calls the admin endpoints", async () => {
    mockClient.get.mockResolvedValue({ items: [] });
    mockClient.post.mockResolvedValue({});
    const api = createTicketingAdminApi(mockClient as never);
    await api.payouts();
    expect(mockClient.get).toHaveBeenLastCalledWith("/api/v1/admin/ticketing/payouts", AUTH);
    await api.payouts("COMPLETED");
    expect(mockClient.get).toHaveBeenLastCalledWith("/api/v1/admin/ticketing/payouts?status=COMPLETED", AUTH);
    await api.completePayout("po1", "REF-1");
    expect(mockClient.post).toHaveBeenLastCalledWith("/api/v1/admin/ticketing/payouts/po1/complete", { transferReference: "REF-1" }, AUTH);
    await api.failPayout("po1", "Bounced");
    expect(mockClient.post).toHaveBeenLastCalledWith("/api/v1/admin/ticketing/payouts/po1/fail", { reason: "Bounced" }, AUTH);
    await api.rejectAccount("acc1", "Name mismatch");
    expect(mockClient.post).toHaveBeenLastCalledWith("/api/v1/admin/ticketing/payout-accounts/acc1/reject", { notes: "Name mismatch" }, AUTH);
    await api.verifyAccount("acc1");
    expect(mockClient.post).toHaveBeenLastCalledWith("/api/v1/admin/ticketing/payout-accounts/acc1/verify", {}, AUTH);
  });

  it("probes admin access once per client", async () => {
    const admin = { get: jest.fn(() => Promise.resolve({})) };
    const member = { get: jest.fn(() => Promise.reject(new ApiError({ code: "FORBIDDEN", httpStatus: 403 }))) };
    expect(await probePlatformAdmin(admin as never)).toBe(true);
    expect(await probePlatformAdmin(admin as never)).toBe(true);
    expect(admin.get).toHaveBeenCalledTimes(1);
    expect(admin.get).toHaveBeenCalledWith("/api/v1/admin/access", AUTH);
    expect(await probePlatformAdmin(member as never)).toBe(false);
  });
});

function routeGets(payouts: unknown[], accounts: unknown[], refunds: unknown[] = []) {
  mockClient.get.mockImplementation((path: string) => {
    if (path === "/api/v1/admin/ticketing/ticket-refunds/manual") return Promise.resolve({ items: refunds });
    if (path.startsWith("/api/v1/admin/ticketing/payouts")) return Promise.resolve({ items: payouts });
    if (path.startsWith("/api/v1/admin/ticketing/payout-accounts")) return Promise.resolve({ items: accounts });
    if (path === "/api/v1/events/e1") return Promise.resolve({ event: { id: "e1", title: "Leeds Habesha Night" } });
    return Promise.reject(new Error("unexpected " + path));
  });
}

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <TicketingAdminScreen />
    </SafeAreaProvider>,
  );
}

describe("TicketingAdminScreen", () => {
  beforeEach(() => jest.clearAllMocks());

  it("approves a requested payout with the account details in view", async () => {
    routeGets([payout()], [account()]);
    mockClient.post.mockResolvedValue(payout({ status: "PROCESSING" }));
    const confirm = jest
      .spyOn(Alert, "alert")
      .mockImplementation((_t, _m, buttons) => buttons?.find((b) => b.text === "Approve")?.onPress?.());
    await mount();
    expect(await screen.findByText("Leeds Habesha Night", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText("12345678")).toBeTruthy();
    expect(screen.getByText("123456")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Approve"));
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/admin/ticketing/payouts/po1/approve", {}, AUTH);
    expect(await screen.findByLabelText("Mark as paid", {}, { timeout: 5000 })).toBeTruthy();
    confirm.mockRestore();
  });

  it("marks an approved payout as paid with a transfer reference", async () => {
    routeGets([payout({ status: "PROCESSING" })], [account()]);
    mockClient.post.mockResolvedValue(payout({ status: "COMPLETED", transferReference: "BANK-REF-9" }));
    await mount();
    await fireEvent.press(await screen.findByLabelText("Mark as paid", {}, { timeout: 5000 }));
    await fireEvent.press(screen.getAllByLabelText("Mark as paid").at(-1)!);
    expect(screen.getByText("Please add the transfer reference.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Transfer reference"), "BANK-REF-9");
    await fireEvent.press(screen.getAllByLabelText("Mark as paid").at(-1)!);
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/admin/ticketing/payouts/po1/complete",
        { transferReference: "BANK-REF-9" },
        AUTH,
      ),
    );
    // Paid payouts leave the open queue.
    expect(await screen.findByText("No payouts waiting")).toBeTruthy();
  });

  it("lists refunds to pay by hand with who to pay, and settles one with a reference", async () => {
    routeGets([], [], [
      {
        id: "r1",
        orderId: "o1",
        orderNumber: "TKT-100",
        eventId: "e1",
        eventTitle: "Leeds Habesha Night",
        refundAmount: 20,
        currencyCode: "GBP",
        buyerName: "Hana B",
        buyerEmail: "hana@example.org",
        paymentProvider: "STRIPE",
        providerFailedAt: "2026-06-03T09:00:00Z",
        providerFailureCode: "expired_or_canceled_card",
        createdAt: "2026-06-02T09:00:00Z",
      },
    ]);
    mockClient.post.mockResolvedValue({});
    await mount();
    await fireEvent.press(await screen.findByRole("tab", { name: "Refunds, 1 to pay" }, { timeout: 5000 }));
    expect(screen.getByText(/bank returned this refund/)).toBeTruthy();
    expect(screen.getByText("hana@example.org")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Mark as paid"));
    await fireEvent.changeText(screen.getByLabelText("Transfer reference"), "BANK-7");
    await fireEvent.press(screen.getAllByLabelText("Mark as paid").at(-1)!);
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/admin/ticketing/ticket-refunds/r1/complete-manually",
        { transferReference: "BANK-7" },
        AUTH,
      ),
    );
    expect(await screen.findByText("No refunds to pay")).toBeTruthy();
  });

  it("verifies and rejects payout accounts", async () => {
    routeGets([], [account({ verificationStatus: "PENDING" }), account({ id: "acc2", accountHolderName: "Abebe K", verificationStatus: "PENDING" })]);
    mockClient.post.mockImplementation((path: string) =>
      Promise.resolve(
        path.includes("acc1/verify")
          ? account({ verificationStatus: "VERIFIED" })
          : account({ id: "acc2", accountHolderName: "Abebe K", verificationStatus: "REJECTED", verificationNotes: "Name mismatch" }),
      ),
    );
    await mount();
    await fireEvent.press(await screen.findByRole("tab", { name: "Accounts, 2 to verify" }, { timeout: 5000 }));
    await fireEvent.press(screen.getAllByLabelText("Verify")[0]);
    await fireEvent.press(screen.getByLabelText("Verify account"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith("/api/v1/admin/ticketing/payout-accounts/acc1/verify", {}, AUTH),
    );
    // The verified account leaves the "To verify" list.
    await waitFor(() => expect(screen.queryByText("Selam T")).toBeNull());

    await fireEvent.press(screen.getByLabelText("Reject"));
    await fireEvent.changeText(screen.getByLabelText("Reason (shown to the organiser)"), "Name mismatch");
    await fireEvent.press(screen.getByLabelText("Reject account"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/admin/ticketing/payout-accounts/acc2/reject",
        { notes: "Name mismatch" },
        AUTH,
      ),
    );
    expect(await screen.findByText("No accounts to verify")).toBeTruthy();
  });

  it("explains approval needs a verified account", async () => {
    routeGets([payout()], [account({ verificationStatus: "PENDING" })]);
    mockClient.post.mockRejectedValue(
      new ApiError({ code: "VALIDATION_ERROR", httpStatus: 409, backendCode: "PAYOUT_ACCOUNT_NOT_VERIFIED" }),
    );
    const alert = jest.spyOn(Alert, "alert").mockImplementation((title, _m, buttons) => {
      if (title === "Approve payout?") buttons?.find((b) => b.text === "Approve")?.onPress?.();
    });
    await mount();
    await fireEvent.press(await screen.findByLabelText("Approve", {}, { timeout: 5000 }));
    await waitFor(() =>
      expect(alert).toHaveBeenLastCalledWith(
        "Couldn't update payout",
        "Verify the payout account before approving or paying this payout.",
      ),
    );
    alert.mockRestore();
  });

  it("shows an admins-only state to everyone else", async () => {
    mockClient.get.mockRejectedValue(
      new ApiError({ code: "FORBIDDEN", httpStatus: 403, backendCode: "PLATFORM_ADMIN_REQUIRED" }),
    );
    await mount();
    expect(await screen.findByText("Admins only")).toBeTruthy();
  });
});
