import assert from "node:assert/strict";
import { test } from "node:test";
import {
  categoryLabel,
  countryName,
  countryOptions,
  eventsHref,
  hasActiveFilters,
  isRefinedView,
  parseDay,
  parseDiscoveryParams,
  toApiQuery,
} from "./discovery.ts";

test("defaults when nothing is given", () => {
  const p = parseDiscoveryParams({});
  assert.deepEqual(p, { q: null, category: null, country: null, from: null, to: null, cursor: null });
  assert.equal(hasActiveFilters(p), false);
  assert.equal(isRefinedView(p), false);
});

test("values are validated and normalised", () => {
  const p = parseDiscoveryParams({ q: "  habesha   night ", category: "cultural", country: "gb", from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(p, { q: "habesha night", category: "CULTURAL", country: "GB", from: "2026-11-01", to: "2026-11-30", cursor: null });
  assert.equal(isRefinedView(p), true);
  assert.equal(isRefinedView(parseDiscoveryParams({ cursor: "abc" })), true);
});

test("hostile or malformed input is dropped", () => {
  const p = parseDiscoveryParams({
    category: "x; DROP TABLE",
    country: "GBR",
    from: "2026-13-45",
    to: "tomorrow",
    cursor: "<script>",
  });
  assert.deepEqual(p, { q: null, category: null, country: null, from: null, to: null, cursor: null });
});

test("repeated params use the first value; search is capped", () => {
  assert.equal(parseDiscoveryParams({ country: ["et", "ke"] }).country, "ET");
  assert.equal(parseDiscoveryParams({ q: "a".repeat(500) }).q?.length, 100);
  assert.equal(parseDiscoveryParams({ q: "   " }).q, null);
});

test("a reversed date range is swapped", () => {
  const p = parseDiscoveryParams({ from: "2026-12-01", to: "2026-11-01" });
  assert.equal(p.from, "2026-11-01");
  assert.equal(p.to, "2026-12-01");
});

test("parseDay rejects impossible calendar dates", () => {
  assert.equal(parseDay("2026-02-29"), null);
  assert.equal(parseDay("2028-02-29"), "2028-02-29");
  assert.equal(parseDay(undefined), null);
});

test("opaque cursors are accepted when they look like tokens", () => {
  assert.equal(parseDiscoveryParams({ cursor: "eyJ0IjoxfQ==" }).cursor, "eyJ0IjoxfQ==");
});

test("eventsHref builds shareable URLs; changing a filter starts from the first page", () => {
  const base = parseDiscoveryParams({ q: "night", country: "ET", cursor: "tok1" });
  assert.equal(eventsHref(base, {}), "/events?q=night&country=ET&cursor=tok1");
  assert.equal(eventsHref(base, { category: "SPORTS" }), "/events?q=night&category=SPORTS&country=ET");
  assert.equal(eventsHref(base, { q: null, country: null }), "/events");
  assert.equal(eventsHref(base, { cursor: "tok2" }), "/events?q=night&country=ET&cursor=tok2");
  assert.equal(eventsHref(base, { cursor: null }), "/events?q=night&country=ET");
  assert.equal(eventsHref(parseDiscoveryParams({ q: "a&b=c" }), {}), "/events?q=a%26b%3Dc");
});

test("toApiQuery sends only what the visitor chose (the API defaults to upcoming events)", () => {
  assert.deepEqual(toApiQuery(parseDiscoveryParams({}), 12), { size: "12" });
  const p = parseDiscoveryParams({ q: "krar", category: "cultural", country: "gb", from: "2026-11-10", to: "2026-11-12", cursor: "abc123" });
  assert.deepEqual(toApiQuery(p, 12), {
    size: "12",
    search: "krar",
    category: "CULTURAL",
    country: "GB",
    from: "2026-11-10T00:00:00Z",
    to: "2026-11-12T23:59:59Z",
    cursor: "abc123",
  });
});

test("category and country labels", () => {
  assert.equal(categoryLabel("SOCIAL_GATHERING"), "Social gathering");
  assert.equal(categoryLabel("open_mic"), "Open mic");
  assert.equal(countryName("ET"), "Ethiopia");
  assert.equal(countryName("zz"), "ZZ");
});

test("country options are real countries only, sorted by name", () => {
  const options = countryOptions();
  const codes = new Set(options.map((c) => c.code));
  for (const code of ["ET", "ER", "GB", "US", "KE", "SO"]) assert.ok(codes.has(code), code);
  for (const code of ["ZZ", "EU", "UN", "AA"]) assert.ok(!codes.has(code), code);
  assert.ok(options.length > 200 && options.length < 270, String(options.length));
  const names = options.map((c) => c.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, "en")));
});
