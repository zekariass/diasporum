import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accountDetailRows,
  bpsToPercent,
  bpsToPercentInput,
  deactivateImpact,
  feeModelText,
  feeRuleScope,
  feeText,
  formatAmount,
  maskedAccountLine,
  maskTail,
  payoutActions,
} from "./describe.ts";
import type { PayoutAccount } from "./types.ts";

const account: PayoutAccount = {
  id: "a",
  organiserUserId: "u",
  businessAccountId: null,
  payoutMethod: "BANK_ACCOUNT",
  countryId: "c",
  currencyCode: "GBP",
  accountHolderName: "Abebe Bikila",
  bankName: "Barclays",
  iban: "GB29 NWBK 6016 1331 9268 19",
  accountNumber: null,
  bankDetails: { sort_code: "200415" },
  mobileMoneyProvider: null,
  mobileMoneyPhone: null,
  otherDetails: null,
  verificationStatus: "PENDING",
  verifiedAt: null,
  verificationNotes: null,
  isDefault: true,
  createdAt: "2026-12-01T00:00:00Z",
  masked: false,
};

test("formatAmount formats major-unit decimals sent as numbers or strings", () => {
  assert.equal(formatAmount(12.5, "GBP"), "£12.50");
  assert.equal(formatAmount("1234.5", "GBP"), "£1,234.50");
  assert.equal(formatAmount(null, "GBP"), "—");
  assert.match(formatAmount(1500, "ETB"), /1,500\.00/);
});

test("basis points read as percentages", () => {
  assert.equal(bpsToPercent(250), "2.5%");
  assert.equal(bpsToPercent(500), "5%");
  assert.equal(bpsToPercent(null), "—");
  assert.equal(bpsToPercentInput(1234), "12.34");
  assert.equal(bpsToPercentInput(null), "");
});

test("fee text includes the fixed part only when it is set", () => {
  assert.equal(feeText({ commissionRateBps: 500, fixedFeeMinor: 30, currencyCode: "GBP" }), "5% + £0.30 per ticket");
  assert.equal(feeText({ commissionRateBps: 250, fixedFeeMinor: 0, currencyCode: "GBP" }), "2.5% per ticket");
  assert.equal(feeModelText({ feeModel: "SPLIT", organiserSplitBps: 4000 }), "Split: organiser pays 40%, buyer the rest");
  assert.equal(feeModelText({ feeModel: "BUYER_PAYS", organiserSplitBps: null }), "Buyer pays the fee");
});

test("fee rule scope names the market and the category", () => {
  const names = new Map([["ke", "Kenya (KE)"]]);
  assert.deepEqual(feeRuleScope({ countryId: "ke", countryCode: "KE", eventCategoryId: "x", eventCategoryKey: "MUSIC_NIGHTLIFE" }, names), {
    market: "Kenya (KE)",
    category: "Music nightlife",
  });
  assert.deepEqual(feeRuleScope({ countryId: null, countryCode: null, eventCategoryId: null, eventCategoryKey: null }, names), {
    market: "Global (every market without its own rule)",
    category: "All event categories",
  });
  assert.equal(feeRuleScope({ countryId: "de", countryCode: "DE", eventCategoryId: null, eventCategoryKey: null }, names).market, "DE");
});

test("deactivating explains the fallback of each scope", () => {
  assert.match(deactivateImpact({ countryId: "ke", eventCategoryId: "x" }), /all-categories rule/);
  assert.match(deactivateImpact({ countryId: "ke", eventCategoryId: null }), /fall back to the global rule/);
  assert.match(deactivateImpact({ countryId: null, eventCategoryId: null }), /refused/);
});

test("payout actions follow the backend's state machine", () => {
  assert.deepEqual(payoutActions("PENDING"), ["approve", "hold", "reject"]);
  assert.deepEqual(payoutActions("ON_HOLD"), ["approve", "release", "reject"]);
  assert.deepEqual(payoutActions("PROCESSING"), ["complete", "fail"]);
  for (const done of ["COMPLETED", "FAILED", "CANCELLED", "SOMETHING_NEW"]) assert.deepEqual(payoutActions(done), []);
});

test("masking keeps only the last four characters", () => {
  assert.equal(maskTail("GB29 NWBK 6016 1331 9268 19"), "•••• 6819");
  assert.equal(maskTail("123"), "••••");
  assert.equal(maskTail(null), null);
  assert.equal(maskedAccountLine(account), "Bank account · Barclays · •••• 6819");
  assert.equal(
    maskedAccountLine({ ...account, payoutMethod: "MOBILE_MONEY", bankName: null, iban: null, mobileMoneyProvider: "Telebirr", mobileMoneyPhone: "+251911223344" }),
    "Mobile money · Telebirr · •••• 3344",
  );
  assert.equal(maskedAccountLine({ ...account, payoutMethod: "OTHER" }), "Other");
  assert.ok(!maskedAccountLine(account).includes("NWBK"));
});

test("account detail rows list clear values and skip empty ones", () => {
  const rows = accountDetailRows(account);
  assert.deepEqual(
    rows.map((r) => r.label),
    ["Account holder", "Bank", "IBAN", "Sort code", "Currency"],
  );
  assert.equal(rows.find((r) => r.label === "IBAN")?.value, "GB29 NWBK 6016 1331 9268 19");
});
