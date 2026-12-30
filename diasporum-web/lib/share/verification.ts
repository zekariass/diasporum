/**
 * App-link verification files: iOS Universal Links (`/.well-known/apple-app-site-association`) and
 * Android App Links (`/.well-known/assetlinks.json`). Both are built from server env at request time
 * and fail closed: unset or malformed config → null → the route answers 404 rather than publishing
 * a file that would claim (or break) the wrong app.
 *
 * The ids must match diasporum-mobile/app.json (`ios.bundleIdentifier`, `android.package`).
 */

export const IOS_BUNDLE_ID = "com.zekariasn.diasporummobile";
export const ANDROID_PACKAGE = "com.zekariasn.diasporummobile";

/** Share-link paths the app handles (Apple pattern syntax: `*` matches any run of characters). */
export const APP_LINK_PATHS = ["/p/*", "/events/*", "/invite"] as const;

const TEAM_ID = /^[A-Z0-9]{10}$/;
const FINGERPRINT = /^[0-9A-F]{2}(?::[0-9A-F]{2}){31}$/;
const BARE_FINGERPRINT = /^[0-9A-F]{64}$/;

/** Apple Developer Team ID: 10 uppercase letters/digits. */
export function parseAppleTeamId(raw: string | undefined): string | null {
  const value = raw?.trim().toUpperCase();
  return value && TEAM_ID.test(value) ? value : null;
}

/**
 * Comma-separated SHA-256 signing-certificate fingerprints (upload key and Play app-signing key).
 * Accepts `AB:CD:…` or 64 bare hex digits, any case; returns the colon form Android expects,
 * de-duplicated. Malformed entries are dropped.
 */
export function parseCertFingerprints(raw: string | undefined): string[] {
  const out = new Set<string>();
  for (const part of (raw ?? "").split(",")) {
    const value = part.trim().toUpperCase();
    if (FINGERPRINT.test(value)) out.add(value);
    else if (BARE_FINGERPRINT.test(value)) out.add(value.match(/../g)!.join(":"));
  }
  return [...out];
}

export function buildAppleAppSiteAssociation(teamId: string) {
  return {
    applinks: {
      details: [
        {
          appIDs: [`${teamId}.${IOS_BUNDLE_ID}`],
          components: APP_LINK_PATHS.map((path) => ({ "/": path })),
        },
      ],
    },
  };
}

export function buildAssetLinks(fingerprints: string[]) {
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: ANDROID_PACKAGE,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

type Env = Record<string, string | undefined>;

/** The AASA document for `APPLE_TEAM_ID`, or null when it is unset or invalid. */
export function appleAppSiteAssociation(env: Env = process.env) {
  const teamId = parseAppleTeamId(env.APPLE_TEAM_ID);
  return teamId ? buildAppleAppSiteAssociation(teamId) : null;
}

/** The Digital Asset Links statement for `ANDROID_SHA256_CERT_FINGERPRINTS`, or null when none are valid. */
export function assetLinks(env: Env = process.env) {
  const fingerprints = parseCertFingerprints(env.ANDROID_SHA256_CERT_FINGERPRINTS);
  return fingerprints.length > 0 ? buildAssetLinks(fingerprints) : null;
}
