/**
 * Pure helpers behind the redesigned auth + onboarding screens.
 */

import {
  isPasswordAcceptable,
  isValidEmail,
  passwordRules,
} from "@/features/authentication/utils/password-rules";
import {
  clearRegistrationName,
  pendingRegistrationName,
  rememberRegistrationName,
  suggestUsername,
  usernameSuggestions,
} from "@/features/onboarding/utils/pending-registration";
import { communityArtwork } from "@/features/onboarding/utils/community-artwork";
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
    ["Abel Tesfaye", "abel_tesfaye"],
    ["  Zoë  Ñúñez ", "zoe_nunez"],
    ["Mary-Jane O'Neil", "mary_jane_o_neil"],
    ["A very long display name indeed", "a_very_long_display"],
    ["Al", ""],
    ["አበበ", ""],
  ])("%s → %s", (name, expected) => {
    const u = suggestUsername(name);
    expect(u).toBe(expected);
    if (u) expect(u).toMatch(/^[a-z0-9_]{3,20}$/);
  });
});

describe("pending registration name", () => {
  afterEach(() => clearRegistrationName());

  it("keeps a trimmed name until cleared", () => {
    rememberRegistrationName("  Abel Tesfaye ");
    expect(pendingRegistrationName()).toBe("Abel Tesfaye");
    clearRegistrationName();
    expect(pendingRegistrationName()).toBeNull();
  });

  it("ignores blank names", () => {
    rememberRegistrationName("   ");
    expect(pendingRegistrationName()).toBeNull();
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
    ["Abel Tesfaye", ["abel_tesfaye", "abeltesfaye", "abel_t"]],
    ["Mary-Jane O'Neil", ["mary_jane_o_neil", "maryjaneoneil", "mary_n"]],
    ["Zoë", ["zoe"]],
    ["Al", []],
    ["አበበ", []],
  ])("%p → %p", (name, expected) => {
    const ideas = usernameSuggestions(name as string);
    expect(ideas).toEqual(expected);
    ideas.forEach((u) => expect(u).toMatch(/^[a-z0-9_]{3,20}$/));
  });
});

describe("communityArtwork", () => {
  it("uses the UK scene only for UK communities", () => {
    expect(communityArtwork("GB")).toBe(communityArtwork("gb"));
    expect(communityArtwork("GB")).not.toBe(communityArtwork("US"));
    expect(communityArtwork(null)).toBe(communityArtwork("US"));
  });
});
