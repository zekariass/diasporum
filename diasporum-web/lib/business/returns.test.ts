import assert from "node:assert/strict";
import { test } from "node:test";
import { atStake, needsAnswer, problemStatus, reasonLabel, refundAmount, returnStatus, returnSteps, returnTab, tabCount, toAnswer, waitingForParcel, wants } from "./returns.ts";
import type { BuyerProblem, SellerReturn } from "./types.ts";

const pounds = (amountMinor: number) => ({ amountMinor, currencyCode: "GBP", exponent: 2 });
const none = { toAnswer: 0, waiting: 0, finished: 0, problemsToAnswer: 0, problemsOpen: 0, problemsClosed: 0 };
const parcel = (change: Partial<SellerReturn>) => ({
  status: "REQUESTED", requestedAt: "2027-01-02T10:00:00Z", deliveredAt: null, decidedAt: null, resolvedAt: null, refund: null, refundable: pounds(3000), items: [], ...change,
}) as unknown as SellerReturn;
const problem = (change: Partial<BuyerProblem>) => ({ status: "NEEDS_RESPONSE", sellerResponse: null, resolution: null, ...change }) as BuyerProblem;

test("the page opens where an answer is needed", () => {
  assert.equal(returnTab("", none), "TO_ANSWER");
  assert.equal(returnTab("", { ...none, problemsToAnswer: 1 }), "PROBLEMS");
  assert.equal(returnTab("", { ...none, toAnswer: 1, problemsToAnswer: 1 }), "TO_ANSWER");
  assert.equal(returnTab("FINISHED", { ...none, toAnswer: 1 }), "FINISHED");
  assert.equal(returnTab("nonsense", none), "TO_ANSWER");
  assert.equal(tabCount("PROBLEMS", { ...none, problemsOpen: 3, problemsToAnswer: 1 }), 3);
});

test("every status of a return reads well, and only one step is offered", () => {
  assert.equal(returnStatus(parcel({})).label, "To answer");
  assert.equal(returnStatus(parcel({ status: "RETURN_IN_TRANSIT" })).label, "Waiting for parcel");
  assert.equal(returnStatus(parcel({ status: "REJECTED" })).label, "Declined");
  for (const status of ["REQUESTED", "UNDER_REVIEW", "AWAITING_RETURN", "RETURN_IN_TRANSIT", "RECEIVED", "INSPECTED", "REFUND_PENDING", "REFUNDED", "REJECTED", "CLOSED"]) {
    assert.ok(!(toAnswer({ status }) && waitingForParcel({ status })), status);
  }
  assert.equal(reasonLabel("SOMETHING_NEW"), "Another reason");
  assert.equal(wants([{ requestedResolution: "REFUND" }, { requestedResolution: "EXCHANGE" }, { requestedResolution: "REFUND" }] as SellerReturn["items"]), "a refund and a different one");
});

test("the money and the steps follow what happened", () => {
  const now = new Date("2027-01-09T00:00:00Z");
  const refunded = parcel({
    status: "REFUNDED", deliveredAt: "2027-01-01T10:00:00Z", decidedAt: "2027-01-03T10:00:00Z", resolvedAt: "2027-01-05T10:00:00Z",
    refund: { amount: pounds(2500), status: "SUCCEEDED", createdAt: "2027-01-05T10:00:00Z" },
  });
  assert.deepEqual(atStake(refunded), pounds(2500));
  assert.deepEqual(atStake(parcel({})), pounds(3000));
  assert.equal(atStake(parcel({ status: "REJECTED" })), null);
  assert.deepEqual(returnSteps(refunded, "UTC", now).map((s) => s.label), ["Delivered", "Asked for", "Approved", "Refunded £25.00"]);
  assert.deepEqual(returnSteps(parcel({ status: "REJECTED", decidedAt: "2027-01-03T10:00:00Z" }), "UTC", now).map((s) => s.label), ["Asked for", "Declined"]);
});

test("a refund the payment company sent back isn't shown as done", () => {
  const failed = parcel({ status: "REFUNDED", refund: { amount: pounds(2500), status: "FAILED", createdAt: "2027-01-05T10:00:00Z" } });
  assert.deepEqual(returnStatus(failed), { label: "Refund failed", tone: "red" });
  assert.equal(returnSteps(failed, "UTC", new Date("2027-01-06T10:00:00Z")).at(-1)?.label, "Refund of £25.00 failed");
  assert.equal(returnStatus({ ...failed, refund: { ...failed.refund!, status: "SUCCEEDED" } }).label, "Refunded");
});

test("a refund is never more than the return is worth, and never nothing by mistake", () => {
  assert.deepEqual(refundAmount(true, "junk", pounds(3000)), { amountMinor: 3000 });
  assert.deepEqual(refundAmount(false, "12.50", pounds(3000)), { amountMinor: 1250 });
  assert.deepEqual(refundAmount(false, "30", pounds(3000)), { amountMinor: 3000 });
  for (const text of ["", "0", "abc", "-5", "30.01", "1.234"]) assert.ok("error" in refundAmount(false, text, pounds(3000)), text);
});

test("a problem needs one answer, until Diasporum decides", () => {
  assert.equal(needsAnswer(problem({})), true);
  assert.equal(needsAnswer(problem({ sellerResponse: "Sent on Monday" })), false);
  assert.equal(problemStatus(problem({ status: "UNDER_REVIEW" })).label, "Diasporum is checking");
  assert.equal(problemStatus(problem({ status: "CLOSED", resolution: "DECLINED" })).label, "Closed, no refund");
  assert.equal(problemStatus(problem({ status: "CLOSED", resolution: "SOMETHING_NEW" })).label, "Closed");
});
