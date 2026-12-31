import assert from "node:assert/strict";
import { test } from "node:test";
import { canRemoveContent, targetLabel } from "./targets.ts";

test("targetLabel names group chats and humanizes the rest", () => {
  assert.equal(targetLabel("CHAT_ROOM"), "Group chat");
  assert.equal(targetLabel("CHAT_MESSAGE"), "Chat message");
  assert.equal(targetLabel("FEED_COMMENT"), "Feed comment");
  assert.equal(targetLabel("USER"), "User");
});

test("canRemoveContent covers feed and group chat content that was described", () => {
  for (const targetType of ["FEED_POST", "FEED_COMMENT", "CHAT_ROOM", "CHAT_MESSAGE"]) {
    assert.equal(canRemoveContent({ targetType, excerpt: "text" }), true);
    assert.equal(canRemoveContent({ targetType, excerpt: null }), false);
  }
  assert.equal(canRemoveContent({ targetType: "USER", excerpt: "text" }), false);
});
