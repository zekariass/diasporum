import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ANDROID_PACKAGE,
  IOS_BUNDLE_ID,
  appleAppSiteAssociation,
  assetLinks,
  parseAppleTeamId,
  parseCertFingerprints,
} from "./verification.ts";

const FP_A = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0").toUpperCase()).join(":");
const FP_B = "FA:".repeat(31) + "CE";

test("app ids match the mobile app", () => {
  assert.equal(IOS_BUNDLE_ID, "com.zekariasn.diasporummobile");
  assert.equal(ANDROID_PACKAGE, "com.zekariasn.diasporummobile");
});

test("team id: 10 uppercase alphanumerics, trimmed and upper-cased; anything else is rejected", () => {
  assert.equal(parseAppleTeamId("ABCDE12345"), "ABCDE12345");
  assert.equal(parseAppleTeamId("  abcde12345 "), "ABCDE12345");
  for (const bad of [undefined, "", "   ", "ABCDE1234", "ABCDE123456", "ABCDE-1234", "ABCDE12345.com.x"]) {
    assert.equal(parseAppleTeamId(bad), null, String(bad));
  }
});

test("AASA lists the share paths for the iOS app (no query key, so /invite matches with or without ?c=)", () => {
  const aasa = appleAppSiteAssociation({ APPLE_TEAM_ID: "ABCDE12345" });
  assert.deepEqual(aasa, {
    applinks: {
      details: [
        {
          appIDs: ["ABCDE12345.com.zekariasn.diasporummobile"],
          components: [{ "/": "/p/*" }, { "/": "/events/*" }, { "/": "/invite" }],
        },
      ],
    },
  });
  for (const c of aasa!.applinks.details[0].components) assert.equal("?" in c, false);
});

test("AASA is absent without a valid team id", () => {
  assert.equal(appleAppSiteAssociation({}), null);
  assert.equal(appleAppSiteAssociation({ APPLE_TEAM_ID: "" }), null);
  assert.equal(appleAppSiteAssociation({ APPLE_TEAM_ID: "nope" }), null);
});

test("fingerprints: comma-separated, normalised to upper-case colon form, de-duplicated, malformed dropped", () => {
  assert.deepEqual(parseCertFingerprints(`${FP_A}, ${FP_B.toLowerCase()}`), [FP_A, FP_B]);
  assert.deepEqual(parseCertFingerprints(FP_A.replaceAll(":", "")), [FP_A]);
  assert.deepEqual(parseCertFingerprints(`${FP_A},${FP_A.toLowerCase()},,`), [FP_A]);
  assert.deepEqual(parseCertFingerprints(`AB:CD, ${FP_A.slice(3)}, ${FP_B}`), [FP_B]);
  assert.deepEqual(parseCertFingerprints(undefined), []);
  assert.deepEqual(parseCertFingerprints(" , "), []);
});

test("assetlinks.json delegates all URLs to the Android app", () => {
  assert.deepEqual(assetLinks({ ANDROID_SHA256_CERT_FINGERPRINTS: `${FP_A},${FP_B}` }), [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: "com.zekariasn.diasporummobile",
        sha256_cert_fingerprints: [FP_A, FP_B],
      },
    },
  ]);
});

test("assetlinks.json is absent without a valid fingerprint", () => {
  assert.equal(assetLinks({}), null);
  assert.equal(assetLinks({ ANDROID_SHA256_CERT_FINGERPRINTS: "" }), null);
  assert.equal(assetLinks({ ANDROID_SHA256_CERT_FINGERPRINTS: "not-a-fingerprint" }), null);
});
