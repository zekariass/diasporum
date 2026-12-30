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
    plugins: [...(config.plugins ?? []), ...(uploadsSourceMaps ? ["@sentry/react-native"] : [])],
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
