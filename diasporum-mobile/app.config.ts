/**
 * Dynamic additions to app.json (which stays the source of truth):
 *
 * - iOS Universal Links / Android App Links for the public website, so share
 *   links (https://<site>/p/<id>, /events/<id>, /invite) open the app when it
 *   is installed. Only when EXPO_PUBLIC_SITE_URL is an https origin; the site
 *   must serve the matching apple-app-site-association / assetlinks.json
 *   (diasporum-web, APPLE_TEAM_ID / ANDROID_SHA256_CERT_FINGERPRINTS).
 * - The EAS project id the Expo push token is issued for, from
 *   EXPO_PUBLIC_EAS_PROJECT_ID when set (else extra.eas.projectId in app.json,
 *   which `eas init` asks you to add).
 * - Google Mobile Ads (AdMob), for Google ads in feed slots members' ads leave
 *   empty. The SDK needs an AdMob app id in every build: ADMOB_ANDROID_APP_ID /
 *   ADMOB_IOS_APP_ID (build-time, public ids), else Google's sample app ids,
 *   which only ever serve test ads. Measurement waits until the app starts the
 *   SDK, which it only does once the server sends a Google ad slot.
 * - Sentry's build plugin, which uploads source maps in release builds. Only
 *   with SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT set: without them the
 *   upload step fails the whole build. Crash reports work without the plugin.
 */
import type { ConfigContext, ExpoConfig } from "expo/config";

function siteHost(value: string | undefined): string | null {
  try {
    const url = new URL((value ?? "").trim());
    return url.protocol === "https:" ? url.host : null;
  } catch {
    return null;
  }
}

/** Google's sample AdMob app ids: test ads only. */
const ADMOB_SAMPLE_APP_IDS = {
  android: "ca-app-pub-3940256099942544~3347511713",
  ios: "ca-app-pub-3940256099942544~1458002511",
};
const ADMOB_APP_ID = /^ca-app-pub-\d{16}~\d{10}$/;

function admobAppId(value: string | undefined, sample: string): string {
  const id = (value ?? "").trim();
  return ADMOB_APP_ID.test(id) ? id : sample;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const host = siteHost(process.env.EXPO_PUBLIC_SITE_URL);
  const projectId =
    (process.env.EXPO_PUBLIC_EAS_PROJECT_ID ?? "").trim() || config.extra?.eas?.projectId;

  const uploadsSourceMaps = [
    process.env.SENTRY_AUTH_TOKEN,
    process.env.SENTRY_ORG,
    process.env.SENTRY_PROJECT,
  ].every((value) => (value ?? "").trim() !== "");

  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      [
        "react-native-google-mobile-ads",
        {
          androidAppId: admobAppId(process.env.ADMOB_ANDROID_APP_ID, ADMOB_SAMPLE_APP_IDS.android),
          iosAppId: admobAppId(process.env.ADMOB_IOS_APP_ID, ADMOB_SAMPLE_APP_IDS.ios),
          delayAppMeasurementInit: true,
          userTrackingUsageDescription:
            "Diasporum uses this to show you ads that are more relevant to you. Members' own posts and ads are not affected.",
        },
      ],
      ...(uploadsSourceMaps ? ["@sentry/react-native"] : []),
    ],
    name: config.name ?? "diasporum-mobile",
    slug: config.slug ?? "diasporum-mobile",
    ios: {
      ...config.ios,
      ...(host
        ? { associatedDomains: [...(config.ios?.associatedDomains ?? []), `applinks:${host}`] }
        : {}),
    },
    android: {
      ...config.android,
      ...(host
        ? {
            intentFilters: [
              ...(config.android?.intentFilters ?? []),
              {
                action: "VIEW",
                autoVerify: true,
                data: [
                  { scheme: "https", host, pathPrefix: "/p/" },
                  { scheme: "https", host, pathPrefix: "/events/" },
                  { scheme: "https", host, path: "/invite" },
                ],
                category: ["BROWSABLE", "DEFAULT"],
              },
            ],
          }
        : {}),
    },
    extra: {
      ...config.extra,
      ...(projectId ? { eas: { ...config.extra?.eas, projectId } } : {}),
    },
  };
};
