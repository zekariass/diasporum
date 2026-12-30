import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_HOME_LINK, inviteAppLink, isPostId, postAppLink, postPath } from "./links.ts";

const ID = "0b6f4f3e-2c1d-4b8a-9e7f-5a4b3c2d1e0f";

test("post ids must be UUIDs", () => {
  assert.equal(isPostId(ID), true);
  assert.equal(isPostId(ID.toUpperCase()), true);
  assert.equal(isPostId("123"), false);
  assert.equal(isPostId("../events"), false);
  assert.equal(isPostId(`${ID}/x`), false);
});

test("share and app links", () => {
  assert.equal(postPath(ID), `/p/${ID}`);
  assert.equal(postAppLink(ID), `diasporummobile://posts/${ID}`);
  assert.equal(APP_HOME_LINK, "diasporummobile://");
});

test("invite: a community UUID opens the community, anything else the app home", () => {
  assert.equal(inviteAppLink(ID), `diasporummobile://community/${ID}`);
  for (const bad of [undefined, "", "abc", `${ID}?x=1`, "javascript:alert(1)", [ID, ID], [ID]]) {
    assert.equal(inviteAppLink(bad), APP_HOME_LINK, JSON.stringify(bad));
  }
});
