import assert from "node:assert/strict";
import { test } from "node:test";
import { canCancel } from "./event-input.ts";
import { accountLabel, breakdownLines, payoutDetail, payoutReason, payoutTitle, shopPayoutStatus } from "./money.ts";
import { canRefund, sum, ticketLook, ticketNames } from "./refunds.ts";
import type { EventPayoutAccount, ShopPayout, TicketOrder } from "./types.ts";

const pounds = (amountMinor: number) => ({ amountMinor, currencyCode: "GBP", exponent: 2 });
const ticket = (status: string, refundStatus: string | null = null) => ({ status, refundStatus }) as TicketOrder["tickets"][number];

test("only a valid ticket without a refund under way can be given back", () => {
  assert.equal(canRefund(ticket("VALID")), true);
  assert.equal(canRefund(ticket("VALID", "REJECTED")), true);
  assert.equal(canRefund(ticket("VALID", "FAILED")), true);
  for (const t of [ticket("VALID", "PENDING"), ticket("VALID", "PROCESSING"), ticket("CHECKED_IN"), ticket("REFUNDED", "PROCESSED"), ticket("CANCELLED")]) {
    assert.equal(canRefund(t), false);
  }
  assert.equal(ticketLook(ticket("VALID", "PENDING")).label, "Refund asked for");
  assert.equal(ticketLook(ticket("REFUNDED", "PROCESSED")).label, "Refunded");
  assert.equal(ticketLook(ticket("VALID", "REJECTED")).label, "Valid");
});

test("amounts add up to the cent, and tickets are counted by kind", () => {
  assert.equal(sum([0.1, 0.2]), 0.3);
  assert.equal(sum([19.99, 19.99, 19.99]), 59.97);
  assert.equal(sum([]), 0);
  assert.equal(ticketNames(["Standard", "VIP", "Standard"]), "2 × Standard, 1 × VIP");
});

test("an event can be cancelled until it is over", () => {
  const event = { status: "PUBLISHED", cancelledAt: null, startsAt: "2027-01-10T18:00:00Z", endsAt: null };
  assert.equal(canCancel(event, new Date("2027-01-11T17:59:00Z")), true);
  assert.equal(canCancel(event, new Date("2027-01-11T18:00:00Z")), false);
  assert.equal(canCancel({ ...event, endsAt: "2027-01-10T20:00:00Z" }, new Date("2027-01-10T20:00:00Z")), false);
  assert.equal(canCancel({ ...event, status: "DRAFT" }, new Date("2027-01-01T00:00:00Z")), false);
  assert.equal(canCancel({ ...event, cancelledAt: "2027-01-02T00:00:00Z" }, new Date("2027-01-03T00:00:00Z")), false);
});

test("a payout says where it stands and what was taken off", () => {
  const payout = {
    kind: "ORDER_PAYOUT", status: "BLOCKED", reason: "NO_ELIGIBLE_PAYOUT_ROUTE:GBP", amount: pounds(4000), reversed: pounds(0), sellerOrderNumber: "SO-1",
    breakdown: { orderTotal: pounds(5000), commission: pounds(500), platformTaxMinor: 0, sellerNet: pounds(4500), deductions: pounds(500) },
  } as ShopPayout;
  assert.equal(payoutTitle(payout), "Order SO-1");
  assert.match(payoutDetail(payout) ?? "", /can't receive this currency/);
  assert.match(payoutDetail({ ...payout, reason: "SOMETHING_NEW" }) ?? "", /can't be paid out yet/);
  assert.equal(payoutDetail({ ...payout, status: "PAID" }), null);
  assert.equal(payoutReason(null), null);
  assert.equal(shopPayoutStatus("SOMETHING_NEW").label, "In progress");
  const lines = breakdownLines(payout);
  assert.deepEqual(lines.map((l) => l.label), ["The buyer paid", "Dyaspor's fee", "Refunds and other changes", "This payout"]);
  // The lines always add up to the payout.
  assert.equal(lines.slice(0, -1).reduce((n, l) => n + (l.less ? -1 : 1) * l.amount.amountMinor, 0), 4000);
});

test("payout accounts can be told apart", () => {
  const none = { bankName: null, mobileMoneyProvider: null, iban: null, accountNumber: null, mobileMoneyPhone: null, accountHolderName: null } as EventPayoutAccount;
  assert.equal(accountLabel({ ...none, bankName: "City Bank", iban: "••3000" }), "City Bank, ••3000");
  assert.equal(accountLabel({ ...none, payoutMethod: "BANK_ACCOUNT", accountNumber: "••5678" }), "Bank account, ••5678");
  assert.equal(accountLabel({ ...none, accountHolderName: "Gala Org" }), "Gala Org");
  assert.equal(accountLabel(none), "Payout account");
});
