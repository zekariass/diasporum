/**
 * Pure helpers behind the redesigned auth + onboarding screens.
 */

import {
  isPasswordAcceptable,
  isValidEmail,
  passwordRules,
} from "@/features/authentication/utils/password-rules";
import {
  suggestUsername,
  usernameSuggestions,
} from "@/features/onboarding/utils/username-suggestions";
import { quickCountries, shortCountryName } from "@/features/onboarding/utils/quick-countries";
import { splitCommunityName } from "@/features/onboarding/utils/community-name";
import {
  filterCountries,
  groupCountriesByLetter,
} from "@/features/onboarding/utils/country-search";

describe("passwordRules", () => {
  it("reports each requirement independently", () => {
    const met = (pw: string) =>
      Object.fromEntries(passwordRules(pw).map((r) => [r.key, r.met]));
    expect(met("")).toEqual({ length: false, letter: false, number: false });
    expect(met("abcdefgh")).toEqual({ length: true, letter: true, number: false });
    expect(met("12345678")).toEqual({ length: true, letter: false, number: true });
    expect(met("abc1")).toEqual({ length: false, letter: true, number: true });
    expect(met("Ünïcødé9")).toEqual({ length: true, letter: true, number: true });
  });

  it("rejects passwords over the backend maximum", () => {
    expect(isPasswordAcceptable("a1".repeat(64))).toBe(true);
    expect(isPasswordAcceptable("a1".repeat(64) + "x")).toBe(false);
  });
});

describe("isValidEmail", () => {
  it.each([
    ["a@b.co", true],
    ["  a@b.co  ", true],
    ["a@b", false],
    ["a b@c.de", false],
    ["", false],
  ])("%s → %s", (email, ok) => expect(isValidEmail(email)).toBe(ok));
});

describe("suggestUsername", () => {
  it.each([
    ["Abel Tesfaye", "abeltesfaye"],
    ["  Zoë  Ñúñez ", "zoenunez"],
    ["Mary-Jane O'Neil", "maryjaneoneil"],
    ["A very long display name indeed", "averylongdisplayname"],
    ["Al", ""],
    ["አበበ", ""],
  ])("%s → %s", (name, expected) => {
    const u = suggestUsername(name);
    expect(u).toBe(expected);
    if (u) expect(u).toMatch(/^[a-z0-9_]{3,20}$/);
  });
});

describe("country search helpers", () => {
  const country = (id: string, name: string, demonym: string | null, iso2: string, iso3: string) => ({
    id, name, demonym, iso2, iso3, flagEmoji: null, active: true,
  });
  const COUNTRIES = [
    country("gb", "United Kingdom", "British", "GB", "GBR"),
    country("ci", "Côte d'Ivoire", "Ivorian", "CI", "CIV"),
    country("et", "Ethiopia", "Ethiopian", "ET", "ETH"),
    country("er", "Eritrea", "Eritrean", "ER", "ERI"),
  ];

  it("sorts A–Z and matches name, demonym, accents and exact ISO codes", () => {
    const names = (q: string) => filterCountries(COUNTRIES, q).map((c) => c.name);
    expect(names("")).toEqual(["Côte d'Ivoire", "Eritrea", "Ethiopia", "United Kingdom"]);
    expect(names("cote")).toEqual(["Côte d'Ivoire"]);
    expect(names("british")).toEqual(["United Kingdom"]);
    expect(names("  ETH ")).toEqual(["Ethiopia"]);
    expect(names("gb")).toEqual(["United Kingdom"]);
    expect(names("xyz")).toEqual([]);
  });

  it("groups sorted countries under their first letter", () => {
    const sections = groupCountriesByLetter(filterCountries(COUNTRIES, ""));
    expect(sections.map((s) => [s.title, s.data.map((c) => c.id)])).toEqual([
      ["C", ["ci"]],
      ["E", ["er", "et"]],
      ["U", ["gb"]],
    ]);
  });
});

describe("usernameSuggestions", () => {
  it.each([
    ["Abel Tesfaye", ["abeltesfaye", "abel_tesfaye", "abelt"]],
    ["Mary-Jane O'Neil", ["maryjaneoneil", "mary_neil", "maryn"]],
    ["Zoë", ["zoe"]],
    ["Al", []],
    ["አበበ", []],
  ])("%p → %p", (name, expected) => {
    const ideas = usernameSuggestions(name as string);
    expect(ideas).toEqual(expected);
    ideas.forEach((u) => expect(u).toMatch(/^[a-z0-9_]{3,20}$/));
  });
});

describe("quickCountries", () => {
  const country = (iso2: string, name: string) => ({
    id: iso2.toLowerCase(), name, demonym: null, iso2, iso3: `${iso2}X`, flagEmoji: null, active: true,
  });
  const ALL = [
    country("AE", "United Arab Emirates"), country("BR", "Brazil"), country("CA", "Canada"),
    country("DE", "Germany"), country("ER", "Eritrea"), country("ET", "Ethiopia"),
    country("GB", "United Kingdom"), country("IN", "India"), country("NG", "Nigeria"),
  ];
  const ids = (list: { id: string }[]) => list.map((c) => c.id);

  it("offers four tiles per question", () => {
    expect(ids(quickCountries(ALL, "origin", null))).toEqual(["et", "ng", "in", "br"]);
    expect(ids(quickCountries(ALL, "current", "ca"))).toEqual(["gb", "ca", "de", "ae"]);
  });

  it("gives the last tile to a country picked from the full list", () => {
    expect(ids(quickCountries(ALL, "origin", "er"))).toEqual(["et", "ng", "in", "er"]);
  });

  it("skips countries the server does not offer", () => {
    expect(ids(quickCountries(ALL.slice(0, 3), "origin", null))).toEqual(["br"]);
    expect(quickCountries([], "origin", null)).toEqual([]);
  });

  it("shortens names that do not fit a tile", () => {
    expect(ALL.filter((c) => ["GB", "AE", "CA"].includes(c.iso2)).map(shortCountryName)).toEqual(["UAE", "Canada", "UK"]);
  });
});

describe("splitCommunityName", () => {
  it.each([
    ["Ethiopians in UK", ["Ethiopians", "in UK"]],
    ["Ethiopians in the United Kingdom", ["Ethiopians", "in the United Kingdom"]],
    ["Global Habesha", ["Global Habesha", null]],
  ])("%s", (name, expected) => expect(splitCommunityName(name)).toEqual(expected));
});
