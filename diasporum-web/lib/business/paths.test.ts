import assert from "node:assert/strict";
import { test } from "node:test";
import { accountPath, isBusinessLogin, isBusinessPath, isUuid, loginPath, param, parsePage, safeBusinessRedirect, safeTimezone } from "./paths.ts";

const ID = "0b6f7a0e-1c2d-4e3f-8a9b-0c1d2e3f4a5b";

test("only /business and what is below it belongs to the dashboard", () => {
  assert.equal(isBusinessPath("/business"), true);
  assert.equal(isBusinessPath("/business/personal/orders"), true);
  assert.equal(isBusinessPath("/businesses"), false);
  assert.equal(isBusinessLogin("/business/login"), true);
  assert.equal(isBusinessLogin("/business/loginx"), false);
  assert.equal(loginPath(), "/business/login");
  assert.equal(loginPath("expired"), "/business/login?reason=expired");
});

test("account paths leave out empty values and escape the rest", () => {
  assert.equal(accountPath("personal"), "/business/personal");
  assert.equal(accountPath(ID, "orders", { q: "a&b", cursor: null, days: undefined, filter: "" }), `/business/${ID}/orders?q=a%26b`);
  assert.equal(accountPath("../admin", "orders"), "/business/..%2Fadmin/orders");
});

test("signing in only leads back to the dashboard", () => {
  assert.equal(safeBusinessRedirect("/business/personal/orders?filter=PLACED"), "/business/personal/orders?filter=PLACED");
  for (const bad of [
    undefined, "", "/", "/events", "https://evil.example/business", "//evil.example/business", "/\\evil.example/business",
    "/business/../events", "/business/login", "javascript:alert(1)", "/businesses",
  ]) {
    assert.equal(safeBusinessRedirect(bad), null, String(bad));
  }
});

test("ids and query values are checked", () => {
  assert.equal(isUuid(ID), true);
  assert.equal(isUuid(`${ID}/accept`), false);
  assert.equal(isUuid(undefined), false);
  assert.equal(param(["a", "b"]), "a");
  assert.equal(param(undefined), "");
});

test("an unknown timezone becomes UTC", () => {
  assert.equal(safeTimezone("Africa/Addis_Ababa"), "Africa/Addis_Ababa");
  assert.equal(safeTimezone("Mars/Base"), "UTC");
  assert.equal(safeTimezone("../x"), "UTC");
  assert.equal(safeTimezone(undefined), "UTC");
});

test("page numbers from the address", () => {
  assert.equal(parsePage("3"), 3);
  for (const odd of ["", "-1", "1.5", "99999", "x"]) assert.equal(parsePage(odd), 0);
});
