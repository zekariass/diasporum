import assert from "node:assert/strict";
import { test } from "node:test";
import { isFull, isTeamRole, mayChange, parseUsername, planUse, rolesToGive } from "./team.ts";

test("members only give roles below their own, and only change people below them", () => {
  assert.deepEqual(rolesToGive("OWNER").map((r) => r.value), ["ADMINISTRATOR", "EDITOR", "LISTING_MANAGER", "BILLING_MANAGER"]);
  assert.deepEqual(rolesToGive("ADMINISTRATOR").map((r) => r.value), ["EDITOR", "LISTING_MANAGER", "BILLING_MANAGER"]);
  assert.deepEqual(rolesToGive("EDITOR"), []);
  assert.equal(mayChange("OWNER", "ADMINISTRATOR"), true);
  assert.equal(mayChange("ADMINISTRATOR", "ADMINISTRATOR"), false);
  assert.equal(mayChange("ADMINISTRATOR", "OWNER"), false);
  assert.equal(mayChange("EDITOR", "BILLING_MANAGER"), false);
});

test("the owner role can't be given like the others", () => {
  assert.equal(isTeamRole("EDITOR"), true);
  for (const role of ["OWNER", "", "editor", null, 3]) assert.equal(isTeamRole(role), false);
});

test("a username may be typed with its @", () => {
  assert.equal(parseUsername(" @samuel "), "samuel");
  for (const typed of ["", "@", "two words", "x".repeat(61), null, 5]) assert.equal(parseUsername(typed), null);
});

test("plan use reads as words and says when it is full", () => {
  const limits = [
    { featureKey: "AD_CAMPAIGN_CREATE", used: 1, limit: 5 },
    { featureKey: "BUSINESS_PROFILE_CREATE", used: 1, limit: 1 },
    { featureKey: "BUSINESS_TEAM_SEATS", used: 2, limit: 3 },
    { featureKey: "BUSINESS_LOCATION_CREATE", used: 4, limit: null },
  ];
  assert.deepEqual(planUse(limits).map((l) => `${l.label}: ${l.text}`), ["Team members: 2 of 3", "Directory profiles: 1 of 1 (full)", "Locations: 4, no limit"]);
  assert.equal(isFull({ featureKey: "x", used: 4, limit: 3 }), true);
  assert.deepEqual(planUse([]), []);
});
