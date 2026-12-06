/**
 * A community's icon letters: its origin and destination country codes, e.g.
 * "ETUK" for Ethiopians in UK. The United Kingdom shows as "UK" rather than its
 * ISO code, matching the community names.
 */

function displayCode(iso2: string): string {
  const code = iso2.toUpperCase();
  return code === "GB" ? "UK" : code;
}

export function communityCode(
  originIso2: string | null | undefined,
  destinationIso2: string | null | undefined,
): string | null {
  if (!originIso2 || !destinationIso2) return null;
  return `${displayCode(originIso2)}${displayCode(destinationIso2)}`;
}

/** The same letters from a seeded `{origin}-diaspora-in-{destination}` slug. */
export function communityCodeFromSlug(slug: string | null | undefined): string | null {
  const match = slug?.match(/^([a-z]{2})-diaspora-in-([a-z]{2})$/i);
  return match ? communityCode(match[1], match[2]) : null;
}
