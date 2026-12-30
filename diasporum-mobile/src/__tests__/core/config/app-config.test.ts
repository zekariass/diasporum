/** Release builds must not need Sentry credentials: its upload step fails without them. */
import type { ConfigContext, ExpoConfig } from "expo/config";

import appConfig from "../../../../app.config";

const KEYS = ["SENTRY_AUTH_TOKEN", "SENTRY_ORG", "SENTRY_PROJECT"] as const;
const before = { ...process.env };
const build = () =>
  appConfig({ config: { name: "a", slug: "a", plugins: ["expo-router"] } } as unknown as ConfigContext) as ExpoConfig;

afterEach(() => {
  process.env = { ...before };
});

it("adds the Sentry upload step only when all its settings are there", () => {
  KEYS.forEach((k) => delete process.env[k]);
  expect(build().plugins).toEqual(["expo-router"]);
  process.env.SENTRY_AUTH_TOKEN = "t";
  process.env.SENTRY_ORG = "o";
  expect(build().plugins).toEqual(["expo-router"]);
  process.env.SENTRY_PROJECT = "p";
  expect(build().plugins).toEqual(["expo-router", "@sentry/react-native"]);
});
