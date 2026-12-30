import assert from "node:assert/strict";
import { test } from "node:test";
import { describeError } from "../console/messages.ts";
import { COMMUNITY_ACCESS_MESSAGES } from "./messages.ts";
import { resolveModules, stateText, switchImpact } from "./resolve.ts";
import type { ModuleFlag } from "./types.ts";

function flag(moduleKey: string, enabled: boolean, scope: { countryId?: string; communityId?: string } = {}): ModuleFlag {
  return {
    moduleKey,
    flagKey: `COMMUNITY_MODULE_${moduleKey}`,
    countryId: scope.countryId ?? null,
    communityId: scope.communityId ?? null,
    enabled,
    updatedAt: "2026-12-01T00:00:00Z",
  };
}

const MODULES = ["FEED", "REELS", "EVENTS"];

test("a module without any flag is on by default", () => {
  const [feed] = resolveModules({ kind: "global" }, ["FEED"], {});
  assert.deepEqual(feed, { moduleKey: "FEED", enabled: true, source: "default", own: null });
});

test("community beats country beats global", () => {
  const states = resolveModules(
    { kind: "community", communityId: "c1", destinationCountryId: "de" },
    MODULES,
    {
      community: [flag("FEED", true, { communityId: "c1" })],
      country: [flag("FEED", false, { countryId: "de" }), flag("REELS", false, { countryId: "de" })],
      global: [flag("REELS", true), flag("EVENTS", false)],
    },
  );
  assert.deepEqual(
    states.map((s) => [s.moduleKey, s.enabled, s.source, s.own]),
    [
      ["FEED", true, "community", true],
      ["REELS", false, "country", null],
      ["EVENTS", false, "global", null],
    ],
  );
});

test("a country scope ignores community flags and reports its own setting", () => {
  const states = resolveModules({ kind: "country", countryId: "de" }, ["FEED", "REELS"], {
    community: [flag("FEED", false, { communityId: "c1" })],
    country: [flag("REELS", true, { countryId: "de" })],
    global: [flag("REELS", false)],
  });
  assert.deepEqual(states[0], { moduleKey: "FEED", enabled: true, source: "default", own: null });
  assert.deepEqual(states[1], { moduleKey: "REELS", enabled: true, source: "country", own: true });
});

test("the global scope's own setting is the global flag", () => {
  const [feed] = resolveModules({ kind: "global" }, ["FEED"], { global: [flag("FEED", false)], country: [flag("FEED", true)] });
  assert.deepEqual(feed, { moduleKey: "FEED", enabled: false, source: "global", own: false });
});

test("state and impact texts", () => {
  assert.equal(stateText({ enabled: false, source: "country" }), "Off (set for the country)");
  assert.equal(stateText({ enabled: true, source: "default" }), "On (default)");
  assert.match(switchImpact({ kind: "global" }, false, "every community"), /Countries and communities with their own setting keep it/);
  assert.match(switchImpact({ kind: "country", countryId: "de" }, true, "Germany"), /Communities with their own setting keep it/);
  assert.doesNotMatch(switchImpact({ kind: "community", communityId: "c", destinationCountryId: "de" }, false, "X"), /keep it/);
});

test("every community-access code has a specific message", () => {
  for (const code of ["UNKNOWN_COMMUNITY_MODULE", "INVALID_CONFIGURATION_SCOPE", "COUNTRY_NOT_FOUND", "COMMUNITY_NOT_FOUND", "PLATFORM_ADMIN_REQUIRED"]) {
    assert.ok(!describeError(COMMUNITY_ACCESS_MESSAGES, code, "raw").includes("raw"), code);
  }
});
