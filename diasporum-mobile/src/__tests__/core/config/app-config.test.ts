/** Release builds must not need Sentry credentials: its upload step fails without them. */
import type { ConfigContext, ExpoConfig } from "expo/config";

import appConfig from "../../../../app.config";

const KEYS = ["SENTRY_AUTH_TOKEN", "SENTRY_ORG", "SENTRY_PROJECT"] as const;
type Plugin = string | [string, Record<string, unknown>];
const named = (plugins: ExpoConfig["plugins"]) =>
  (plugins as Plugin[]).map((p) => (typeof p === "string" ? p : p[0]));
const admob = (plugins: ExpoConfig["plugins"]) =>
  (plugins as Plugin[]).find((p): p is [string, Record<string, unknown>] =>
    Array.isArray(p) && p[0] === "react-native-google-mobile-ads")?.[1];
const before = { ...process.env };
const build = () =>
  appConfig({ config: { name: "a", slug: "a", plugins: ["expo-router"] } } as unknown as ConfigContext) as ExpoConfig;

afterEach(() => {
  process.env = { ...before };
});

it("adds the Sentry upload step only when all its settings are there", () => {
  KEYS.forEach((k) => delete process.env[k]);
  expect(named(build().plugins)).not.toContain("@sentry/react-native");
  process.env.SENTRY_AUTH_TOKEN = "t";
  process.env.SENTRY_ORG = "o";
  expect(named(build().plugins)).not.toContain("@sentry/react-native");
  process.env.SENTRY_PROJECT = "p";
  expect(named(build().plugins)).toContain("@sentry/react-native");
});

it("always configures Google Mobile Ads, with Google's sample app ids until real ones are set", () => {
  delete process.env.ADMOB_ANDROID_APP_ID;
  delete process.env.ADMOB_IOS_APP_ID;
  expect(admob(build().plugins)).toMatchObject({
    androidAppId: "ca-app-pub-3940256099942544~3347511713",
    iosAppId: "ca-app-pub-3940256099942544~1458002511",
    delayAppMeasurementInit: true,
  });
  process.env.ADMOB_ANDROID_APP_ID = "ca-app-pub-1234567890123456~1234567890";
  process.env.ADMOB_IOS_APP_ID = "not-an-id";
  expect(admob(build().plugins)).toMatchObject({
    androidAppId: "ca-app-pub-1234567890123456~1234567890",
    iosAppId: "ca-app-pub-3940256099942544~1458002511",
  });
});
