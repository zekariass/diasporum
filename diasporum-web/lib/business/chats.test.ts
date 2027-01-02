import assert from "node:assert/strict";
import { test } from "node:test";
import { aboutRows, canMessageBuyer, chatSubject, chatTab, fileLabel, isOfAccount, isOwn, parseHistory, previewLine } from "./chats.ts";
import type { ChatMessage, Conversation } from "./types.ts";

const chat = (businessAccountId: string | null, change: Partial<Conversation> = {}) => ({
  contextType: "GENERAL", contextId: null, section: "MARKETPLACE",
  self: { userId: "me", businessAccountId, displayName: "Shop", avatarUrl: null, publicProfileType: "SHOP", publicProfileId: "shop-1" },
  ...change,
}) as Conversation;
const message = (senderId: string, senderBusinessAccountId: string | null) => ({ senderId, senderBusinessAccountId }) as ChatMessage;

test("kinds of conversation without a name are counted together, most first", () => {
  assert.deepEqual(aboutRows([{ mailbox: "SHOP", count: 2 }, { mailbox: "DIRECT", count: 3 }, { mailbox: "MATCH", count: 1 }]), [
    { key: "DIRECT", label: "Something else", value: 4 }, { key: "SHOP", label: "Your shop", value: 2 },
  ]);
  assert.equal(chatTab("nonsense").show, "ALL");
});

test("a conversation shows only under its own account, and private chats never do", () => {
  assert.equal(isOfAccount(chat("b1"), "b1"), true);
  assert.equal(isOfAccount(chat("b1"), "b2"), false);
  assert.equal(isOfAccount(chat("b1"), null), false);
  assert.equal(isOfAccount(chat(null), null), true);
  assert.equal(isOfAccount(chat(null, { section: "SOCIAL" }), null), false);
});

test("a teammate's message is the business's own", () => {
  assert.equal(isOwn(message("teammate", "b1"), chat("b1").self), true);
  assert.equal(isOwn(message("buyer", null), chat("b1").self), false);
  assert.equal(isOwn(message("me", null), chat(null).self), true);
  // The same person writing for a business isn't the person.
  assert.equal(isOwn(message("me", "b1"), chat(null).self), false);
});

test("the link goes to what the conversation is about", () => {
  assert.deepEqual(chatSubject(chat("b1", { contextType: "SHOP_ORDER", contextId: "o1" })), { page: "orders", query: { shop: "shop-1", order: "o1" }, label: "Open order", needs: "ORDERS" });
  assert.equal(chatSubject(chat("b1", { contextType: "EVENT", contextId: "e1" }))?.query.event, "e1");
  assert.equal(chatSubject(chat("b1")), null);
  assert.equal(chatSubject(chat("b1", { contextType: "SOMETHING_NEW", contextId: "x" })), null);
});

test("history, files and who can be written to", () => {
  assert.deepEqual(["", "1", "10", "11", "0", "-1", "x"].map(parseHistory), [1, 1, 10, 1, 1, 1, 1]);
  assert.equal(fileLabel("application/pdf"), "PDF");
  assert.equal(fileLabel("application/zip"), "File");
  assert.equal(canMessageBuyer("PAYMENT_PENDING"), false);
  assert.equal(canMessageBuyer("DELIVERED"), true);
});

test("the line under a name", () => {
  const at = "2027-01-02T04:00:00Z";
  assert.equal(previewLine({ lastMessagePreview: null, lastMessageAt: null }), "Nothing written yet");
  assert.equal(previewLine({ lastMessagePreview: "[Media]", lastMessageAt: at }), "Photo or file");
  assert.equal(previewLine({ lastMessagePreview: "Hello", lastMessageAt: at }), "Hello");
});
