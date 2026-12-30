import assert from "node:assert/strict";
import { test } from "node:test";
import { appAdsTxt, parsePublisherId } from "./app-ads.ts";

test("accepts a publisher id with or without the ca-app- prefix", () => {
  assert.equal(parsePublisherId(" pub-1234567890123456 "), "pub-1234567890123456");
  assert.equal(parsePublisherId("ca-app-pub-1234567890123456"), "pub-1234567890123456");
});

test("rejects anything else", () => {
  for (const bad of [undefined, "", "pub-123", "1234567890123456", "pub-1234567890123456\ngoogle.com, x"]) {
    assert.equal(parsePublisherId(bad), null, String(bad));
  }
});

test("writes Google's line for the publisher, or nothing when unset", () => {
  assert.equal(
    appAdsTxt({ ADMOB_PUBLISHER_ID: "pub-1234567890123456" }),
    "google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n",
  );
  assert.equal(appAdsTxt({}), null);
});
