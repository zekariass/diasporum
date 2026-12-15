/**
 * Country names inside a sentence: "For sale in the United States", "Nothing for sale in the United
 * Kingdom yet", but "in Kenya". English needs "the" before some country names. It is keyed on ISO 3166
 * alpha-2 where the market has one (names vary: "Gambia" / "The Gambia", "DR Congo"), with a name list
 * as the fallback when only a name is known.
 */

/** Countries (ISO2) that take "the" in a sentence. */
const WITH_ARTICLE_ISO2 = new Set([
  "US", // United States
  "GB", // United Kingdom
  "NL", // Netherlands
  "PH", // Philippines
  "AE", // United Arab Emirates
  "CZ", // Czech Republic (not "Czechia", see below)
  "DO", // Dominican Republic
  "CF", // Central African Republic
  "CD", // Democratic Republic of the Congo
  "CG", // Republic of the Congo
  "GM", // Gambia
  "BS", // Bahamas
  "KM", // Comoros
  "MV", // Maldives
  "MH", // Marshall Islands
  "SB", // Solomon Islands
  "SC", // Seychelles
  "KY", // Cayman Islands
  "CK", // Cook Islands
  "FK", // Falkland Islands
  "FO", // Faroe Islands
  "IM", // Isle of Man
  "MP", // Northern Mariana Islands
  "TC", // Turks and Caicos Islands
  "VG", // British Virgin Islands
  "VI", // US Virgin Islands
]);

/** Lower-case names that take "the", for callers that only have a name. */
const WITH_ARTICLE_NAMES = new Set([
  "united states", "united states of america", "usa", "us", "united kingdom", "uk", "great britain",
  "netherlands", "philippines", "united arab emirates", "uae", "czech republic", "dominican republic",
  "central african republic", "democratic republic of the congo", "republic of the congo", "dr congo",
  "congo", "gambia", "bahamas", "comoros", "maldives", "marshall islands", "solomon islands", "seychelles",
  "cayman islands", "cook islands", "falkland islands", "faroe islands", "isle of man",
  "northern mariana islands", "turks and caicos islands", "british virgin islands", "us virgin islands",
  "u.s. virgin islands",
]);

function bareName(name: string): string {
  return name.trim().replace(/^the\s+/i, "");
}

/** True when the country name takes "the" in a sentence. */
export function countryTakesArticle(name: string | null | undefined, iso2?: string | null): boolean {
  const bare = name ? bareName(name) : "";
  if (!bare && !iso2) return false;
  // "Czechia" is the short name and takes no article; the long name does.
  if (/^czechia$/i.test(bare)) return false;
  const code = iso2?.trim().toUpperCase();
  if (code && WITH_ARTICLE_ISO2.has(code)) return true;
  return WITH_ARTICLE_NAMES.has(bare.toLowerCase());
}

/**
 * The country as it reads inside a sentence: "the United States", "Kenya". `capitalize` for the start of
 * a sentence ("The United States has..."). Empty input gives an empty string.
 */
export function countryInSentence(
  name: string | null | undefined,
  iso2?: string | null,
  options: { capitalize?: boolean } = {},
): string {
  const bare = name ? bareName(name) : "";
  if (!bare) return "";
  if (!countryTakesArticle(bare, iso2)) return bare;
  return `${options.capitalize ? "The" : "the"} ${bare}`;
}
