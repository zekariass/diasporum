import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlain, orderFilter, orderStatus, productTab, publishIssue, reviewStatus } from "./labels.ts";
import { problemText } from "./messages.ts";
import { canMarkSent, linesToSend, sendBy } from "./orders.ts";
import { todayItems } from "./today.ts";
import type { OrderItem, Shipment } from "./types.ts";

const quiet = { shop: null, seesOrders: false, returns: null, unreadMessages: 0, events: null, products: null, ads: null, directory: null };
const item = (id: string, quantity: number, cancelledQuantity = 0) => ({ id, quantity, cancelledQuantity }) as OrderItem;
const parcel = (status: string, ...items: { orderItemId: string; quantity: number }[]) => ({ status, items }) as Shipment;

test("what is left to send leaves out cancelled units and parcels on their way", () => {
  const order = {
    items: [item("a", 3, 1), item("b", 1), item("c", 2)],
    shipments: [parcel("IN_TRANSIT", { orderItemId: "a", quantity: 1 }, { orderItemId: "b", quantity: 1 }), parcel("LOST", { orderItemId: "c", quantity: 2 })],
  };
  assert.deepEqual(linesToSend(order), [{ orderItemId: "a", quantity: 1 }, { orderItemId: "c", quantity: 2 }]);
  assert.equal(canMarkSent(parcel("READY_TO_DISPATCH")), true);
  assert.equal(canMarkSent(parcel("LABEL_PENDING")), false);
});

test("the send-by date shows only while the order waits", () => {
  const now = new Date("2027-01-05T00:00:00Z");
  const order = { status: "ACCEPTED", shipBy: "2027-01-04T00:00:00Z", refundStatus: null };
  assert.deepEqual(sendBy(order, now), { at: order.shipBy, late: true });
  assert.equal(sendBy({ ...order, shipBy: "2027-01-06T00:00:00Z" }, now)?.late, false);
  assert.equal(sendBy({ ...order, status: "DISPATCHED" }, now), null);
  assert.equal(sendBy({ ...order, refundStatus: "REFUNDED" }, now), null);
});

test("unknown statuses and tabs still read well", () => {
  assert.deepEqual(orderStatus("SOMETHING_NEW"), { label: "Something new", tone: "grey" });
  assert.equal(orderFilter("nope"), "ALL");
  assert.equal(productTab("LOW_STOCK"), "LOW_STOCK");
  assert.equal(publishIssue("REQUIRED_ATTRIBUTE_MISSING:color", { color: "Colour" }), 'Fill in "Colour".');
  assert.equal(publishIssue("MEDIA_REQUIRED"), "Add at least one photo.");
  assert.equal(isPlain("Default"), true);
  assert.equal(isPlain("500 g"), false);
  assert.equal(reviewStatus("PUBLISHED"), null);
  assert.equal(reviewStatus("PENDING_REVIEW")?.label, "Being checked");
  assert.equal(reviewStatus("HIDDEN")?.label, "Not shown to buyers");
});

test("the to-do list covers only what the member handles", () => {
  const shop = { shopStatus: "ACTIVE", sellerStatus: "ACTIVE", newOrders: 1, awaitingDispatch: 2, lowStock: 1, openReturns: 0, unansweredReviews: 1 };
  const products = { total: 3, lowStock: 1, byStatus: { REJECTED: 2 } };
  const all = todayItems({ ...quiet, shop, seesOrders: true, products, ads: null, directory: null });
  assert.deepEqual(all.map((i) => i.title), ["1 new order to accept", "2 orders to send", "1 product is running low", "2 products were not approved", "1 shop review without a reply"]);
  assert.deepEqual(todayItems({ ...quiet, shop }), []);
  const series = { total: 0, previousTotal: 0, byDay: [] };
  const directory = { profileCount: 2, unansweredReviews: 2, unansweredProfileId: "p", enquiries: series, saves: series };
  const [review] = todayItems({ ...quiet, directory });
  const returns = { toAnswer: 2, waiting: 1, finished: 4, problemsToAnswer: 1, problemsOpen: 1, problemsClosed: 0 };
  assert.deepEqual(todayItems({ ...quiet, returns, unreadMessages: 1 }).map((i) => [i.title, i.action?.page, i.action?.query.show]), [
    ["1 buyer reported a problem", "returns", "PROBLEMS"], ["2 returns to answer", "returns", "TO_ANSWER"], ["1 unread message", "messages", undefined],
  ]);
  const [refund] = todayItems({ ...quiet, events: { refundRequests: 2, refundEventId: "e" } });
  assert.deepEqual([refund.title, refund.action?.page], ["2 ticket buyers asked for a refund", "events/e/refunds"]);
  assert.equal(review.title, "2 reviews without a reply");
  assert.deepEqual(review.action, { label: "Reply", page: "directory", query: { show: "UNANSWERED", profile: "p" }, at: "reviews" });
});

test("an unknown error code is never the whole message", () => {
  assert.equal(problemText({ code: "CARRIER_NAME_REQUIRED" }), "Say who delivers the parcel.");
  assert.match(problemText({ code: "SOMETHING_NEW" }), /^That didn't work\. .*\(SOMETHING_NEW\)\.$/);
});
