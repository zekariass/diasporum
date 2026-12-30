/** Sentry is off without a DSN and only ever learns the user's id. */
jest.mock("@/core/config/env", () => ({
  appConfig: { appEnv: "production", sentryDsn: "" },
}));

/** A fresh copy of the module (it starts Sentry at most once) and its Sentry mock. */
function load() {
  let mod!: typeof import("@/core/monitoring/sentry");
  let sentry!: jest.Mocked<typeof import("@sentry/react-native")>;
  jest.isolateModules(() => {
    mod = require("@/core/monitoring/sentry");
    sentry = require("@sentry/react-native");
  });
  return { ...mod, sentry };
}

it("does nothing without a DSN", () => {
  const { initSentry, setSentryUser, sentry } = load();
  expect(initSentry("")).toBe(false);
  setSentryUser("u1");
  expect(sentry.init).not.toHaveBeenCalled();
  expect(sentry.setUser).not.toHaveBeenCalled();
});

it("starts once with no personal data and tags only the user id", () => {
  const { initSentry, setSentryUser, sentry } = load();
  expect(initSentry("https://key@sentry.example/1")).toBe(true);
  expect(initSentry("https://key@sentry.example/1")).toBe(true);
  expect(sentry.init).toHaveBeenCalledTimes(1);
  expect(sentry.init).toHaveBeenCalledWith(
    expect.objectContaining({ environment: "production", sendDefaultPii: false, tracesSampleRate: 0.1 }),
  );
  setSentryUser("u1");
  expect(sentry.setUser).toHaveBeenLastCalledWith({ id: "u1" });
  setSentryUser(null);
  expect(sentry.setUser).toHaveBeenLastCalledWith(null);
});

it("drops query strings, so search text and signed photo links stay private", () => {
  const { initSentry, sentry } = load();
  initSentry("https://key@sentry.example/1");
  const options = sentry.init.mock.calls[0][0]!;
  const crumb = options.beforeBreadcrumb!(
    { category: "fetch", data: { url: "https://cdn.example/p.jpg?sig=abc", method: "GET" } },
    {},
  );
  expect(crumb?.data).toEqual({ url: "https://cdn.example/p.jpg", method: "GET" });
  const span = options.beforeSendSpan!({
    op: "http.client",
    description: "GET https://api.example/search?q=secret",
    data: { "http.url": "https://api.example/search?q=secret", "http.query": "?q=secret" },
  } as never);
  expect(JSON.stringify(span)).not.toContain("secret");
});
