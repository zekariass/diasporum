/**
 * Organiser sales: API paths/bodies against EventTicketingController /
 * OrganiserPayoutController, ledger totals, payout copy and refund sorting.
 */
import { createTicketSalesApi } from "@/features/events/services/ticket-sales-api";
import type { PayoutAccount, SalesSummary, TicketRefund } from "@/features/events/types/ticket-types";
import {
  payoutStatusDetail,
  payoutStatusLine,
  pickPayoutAccount,
  salesMoney,
  sortRefunds,
} from "@/features/events/utils/ticket-sales";

const client = {
  get: jest.fn(() => Promise.resolve({})),
  post: jest.fn(() => Promise.resolve({})),
  put: jest.fn(() => Promise.resolve({})),
  patch: jest.fn(() => Promise.resolve({})),
  delete: jest.fn(() => Promise.resolve({})),
};
const api = createTicketSalesApi(client as never);
const AUTH = { authenticated: true };

beforeEach(() => jest.clearAllMocks());

describe("ticketSalesApi", () => {
  it("reads the dashboard", async () => {
    await api.summary("e1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/events/e1/ticketing/summary", AUTH);
    await api.orders("e1", "c/1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/events/e1/ticketing/orders?cursor=c%2F1&limit=20", AUTH);
    await api.refunds("e1", "PENDING");
    expect(client.get).toHaveBeenCalledWith("/api/v1/events/e1/ticketing/refunds?status=PENDING", AUTH);
    await api.payouts("e1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/events/e1/ticketing/payouts", AUTH);
    await api.payoutAccounts("b1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/me/payout-accounts?businessAccountId=b1", AUTH);
    await api.payoutAccounts(null);
    expect(client.get).toHaveBeenLastCalledWith("/api/v1/me/payout-accounts", AUTH);
  });

  it("acts on refunds and payouts", async () => {
    await api.refundOrder("e1", { orderId: "o1", refundType: "ORGANISER_INITIATED", reason: "Venue change" });
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/events/e1/ticketing/refunds",
      { orderId: "o1", refundType: "ORGANISER_INITIATED", reason: "Venue change" },
      AUTH,
    );
    await api.approveRefund("r1");
    expect(client.post).toHaveBeenCalledWith("/api/v1/ticket-refunds/r1/approve", {}, AUTH);
    await api.rejectRefund("r1", "Past the deadline");
    expect(client.post).toHaveBeenCalledWith("/api/v1/ticket-refunds/r1/reject", { note: "Past the deadline" }, AUTH);
    await api.rejectRefund("r2");
    expect(client.post).toHaveBeenLastCalledWith("/api/v1/ticket-refunds/r2/reject", {}, AUTH);
    await api.requestPayout("e1", "acc1", "key-1");
    expect(client.post).toHaveBeenLastCalledWith(
      "/api/v1/organiser-payouts",
      { eventId: "e1", payoutAccountId: "acc1", idempotencyKey: "key-1" },
      AUTH,
    );
  });
});

const summary = (over: Partial<SalesSummary["payout"]> = {}): SalesSummary => ({
  eventId: "e1",
  currencyCode: "GBP",
  ordersPaid: 4,
  ticketsSold: 6,
  ticketsCheckedIn: 1,
  ticketsRefunded: 1,
  ledgerByEntryType: {
    TICKET_SALE: { credit: 90, debit: 0 },
    PLATFORM_FEE: { credit: 0, debit: 6 },
    FEE_REFUND: { credit: 1, debit: 0 },
    REFUND_DEDUCTION: { credit: 0, debit: 15 },
    PAYOUT: { credit: 0, debit: 20 },
  },
  payout: {
    ledgerBalance: 50,
    pendingPayouts: 0,
    availableBalance: 50,
    minPayoutAmount: 10,
    payoutDelayDays: 7,
    eligibleAt: "2026-06-08T00:00:00Z",
    feeConfigured: true,
    eligible: true,
    blockedReason: null,
    ...over,
  },
});

describe("sales helpers", () => {
  it("derives money totals from the ledger", () => {
    expect(salesMoney(summary())).toEqual({ gross: 90, fees: 5, refunds: 15, paidOut: 20, balance: 50 });
  });

  it("explains payout readiness", () => {
    expect(payoutStatusLine(summary().payout, "GBP")).toMatch(/50\.00 is ready to pay out/);
    expect(
      payoutStatusLine(summary({ eligible: false, blockedReason: "PAYOUT_NOT_YET_ELIGIBLE" }).payout, "GBP"),
    ).toMatch(/^Payouts open on .*7 days after the event/);
    expect(
      payoutStatusLine(summary({ eligible: false, blockedReason: "PAYOUT_BELOW_MINIMUM", availableBalance: 4 }).payout, "GBP"),
    ).toMatch(/minimum payout is £10\.00/);
  });

  it("explains why a payout is blocked by a cancelled event or an open dispute", () => {
    expect(
      payoutStatusLine(summary({ eligible: false, blockedReason: "PAYOUT_BLOCKED_EVENT_CANCELLED" }).payout, "GBP"),
    ).toMatch(/cancelled.*refunded automatically/i);
    expect(
      payoutStatusLine(summary({ eligible: false, blockedReason: "PAYOUT_BLOCKED_OPEN_DISPUTE" }).payout, "GBP"),
    ).toMatch(/open dispute/i);
  });

  it("describes each payout state in plain English", () => {
    const p = (status: string, over: Record<string, unknown> = {}) => ({ status, ...over }) as never;
    expect(payoutStatusDetail(p("PENDING"))).toMatch(/waiting for diasporum/i);
    expect(payoutStatusDetail(p("PROCESSING"))).toMatch(/being sent/i);
    expect(payoutStatusDetail(p("COMPLETED", { completedAt: "2026-06-09T10:00:00Z", transferReference: "TR-1" }))).toMatch(/Paid on .*TR-1/);
    expect(payoutStatusDetail(p("FAILED"))).toMatch(/back in your balance/i);
    expect(payoutStatusDetail(p("CANCELLED", { failureReason: "Bank details unclear" }))).toMatch(/Not approved: Bank details unclear/);
  });

  it("puts pending refunds first, oldest first", () => {
    const r = (id: string, status: string, createdAt: string) => ({ id, status, createdAt }) as TicketRefund;
    const sorted = sortRefunds([
      r("done-old", "PROCESSED", "2026-01-01T00:00:00Z"),
      r("pending-new", "PENDING", "2026-01-03T00:00:00Z"),
      r("done-new", "PROCESSED", "2026-01-04T00:00:00Z"),
      r("pending-old", "PENDING", "2026-01-02T00:00:00Z"),
    ]);
    expect(sorted.map((x) => x.id)).toEqual(["pending-old", "pending-new", "done-new", "done-old"]);
  });

  it("picks the default usable payout account", () => {
    const a = (id: string, over: Partial<PayoutAccount> = {}) =>
      ({ id, isDefault: false, verificationStatus: "VERIFIED", payoutMethod: "BANK_TRANSFER", ...over }) as PayoutAccount;
    expect(pickPayoutAccount([a("1"), a("2", { isDefault: true })])?.id).toBe("2");
    expect(pickPayoutAccount([a("1", { isDefault: true, verificationStatus: "REJECTED" }), a("2")])?.id).toBe("2");
    expect(pickPayoutAccount([])).toBeNull();
  });
});
