import {
  PLATFORM_TAX_LABEL,
  payoutBreakdownLines,
  payoutDateLine,
  payoutStatusDetail,
  payoutStatusLabel,
  payoutTitle,
  platformTaxMoney,
} from "@/features/shop/utils/payout-history";
import type { Money, SellerPayoutItem } from "@/features/shop/types/shop-types";

const usd = (amountMinor: number) => ({ amountMinor, currencyCode: "USD", exponent: 2 });
const formatMoney = (m: Money) => `$${(m.amountMinor / 100).toFixed(2)}`;

const item = (over: Partial<SellerPayoutItem>): SellerPayoutItem => ({
  id: "p1", kind: "ORDER_PAYOUT", status: "PAID", reason: null, amount: usd(4050), reversed: usd(0),
  sellerOrderId: "so1", sellerOrderNumber: "SO-1001", breakdown: null, destinationLabel: null,
  createdAt: "2026-12-01T10:00:00Z", paidAt: null, updatedAt: null, ...over,
});

describe("payout history wording", () => {
  it("names each kind of payout, with the order when there is one", () => {
    expect(payoutTitle(item({}))).toBe("Order payout · SO-1001");
    expect(payoutTitle(item({ kind: "BALANCE_PAYOUT", sellerOrderNumber: null }))).toBe("Balance payout");
    expect(payoutTitle(item({ kind: "MANUAL_PAYOUT" }))).toBe("Bank or mobile money payout · SO-1001");
    expect(payoutTitle(item({ kind: "SOMETHING_NEW", sellerOrderNumber: null }))).toBe("Payout");
  });

  it("gives every status a friendly label and never echoes an unknown code", () => {
    expect(payoutStatusLabel("AWAITING_MANUAL_PAYMENT")).toBe("Being sent by our team");
    expect(payoutStatusLabel("PAID")).toBe("Paid");
    expect(payoutStatusLabel("FAILED")).toBe("Didn't go through");
    expect(payoutStatusLabel("BLOCKED")).toBe("On hold");
    expect(payoutStatusLabel("SOME_NEW_STATE")).toBe("In progress");
  });

  it("explains blocked and failed payouts in plain words, without codes", () => {
    const blocked = payoutStatusDetail(item({ status: "BLOCKED", reason: "SELLER_NOT_ACTIVE" }), formatMoney);
    expect(blocked).toBe("Payouts are paused while your seller account is under review.");
    const unknown = payoutStatusDetail(item({ status: "BLOCKED", reason: "WEIRD_NEW_CODE" }), formatMoney);
    expect(unknown).toBe("These earnings can't be paid out yet. Check your payout settings.");
    const manualFailed = payoutStatusDetail(item({ kind: "MANUAL_PAYOUT", status: "FAILED",
      reason: "MANUAL_PAYOUT_FAILED" }), formatMoney);
    expect(manualFailed).toMatch(/couldn't pay this into your payout account/);
    const failed = payoutStatusDetail(item({ status: "FAILED", reason: "account_closed" }), formatMoney) ?? "";
    expect(failed).not.toMatch(/account_closed|Account Closed/);
    const awaiting = payoutStatusDetail(item({ kind: "MANUAL_PAYOUT", status: "AWAITING_MANUAL_PAYMENT",
      destinationLabel: "Dashen Bank ****6789" }), formatMoney);
    expect(awaiting).toBe("Our finance team will send this payout to Dashen Bank ****6789. We'll let you know when it's paid.");
    expect(payoutStatusDetail(item({ status: "PARTIALLY_REVERSED", reversed: usd(500) }), formatMoney))
      .toBe(`${formatMoney(usd(500))} of this payout was taken back for a refund or dispute.`);
    expect(payoutStatusDetail(item({}), formatMoney)).toBeNull();
  });

  it("breaks an order payout down with the tax Diasporum collected and pays", () => {
    const lines = payoutBreakdownLines({
      orderTotal: usd(4950), commission: usd(450), platformTaxMinor: 450, sellerNet: usd(4050), deductions: usd(0),
    }, usd(4050));
    expect(lines.map((l) => [l.label, l.money.amountMinor, l.deduct])).toEqual([
      ["Order total", 4950, false],
      ["Commission", 450, true],
      [PLATFORM_TAX_LABEL, 450, true],
      ["This payout", 4050, false],
    ]);
    expect(PLATFORM_TAX_LABEL).toBe("Tax collected and paid by Diasporum");
  });

  it("shows deductions and the net only when something was deducted, and no tax line when the seller owes it", () => {
    const lines = payoutBreakdownLines({
      orderTotal: usd(4950), commission: usd(0), platformTaxMinor: 0, sellerNet: usd(4950), deductions: usd(950),
    }, usd(4000));
    expect(lines.map((l) => l.label)).toEqual(["Order total", "Your net", "Refunds, disputes and other deductions",
      "This payout"]);
    expect(platformTaxMoney(0, usd(1))).toBeNull();
    expect(platformTaxMoney(undefined, usd(1))).toBeNull();
    expect(platformTaxMoney(450, usd(1))).toEqual(usd(450));
  });

  it("dates a payout by when it was paid, else when it was created", () => {
    expect(payoutDateLine(item({ paidAt: "2026-12-03T10:00:00Z" }))).toMatch(/^Paid /);
    expect(payoutDateLine(item({}))).toMatch(/^Created /);
    expect(payoutDateLine(item({ createdAt: "not a date" }))).toBe("");
  });
});
