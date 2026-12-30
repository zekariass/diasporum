/** Username ideas offered while the user types their name in onboarding. */

/** The parts of a name that can go in a username: lowercase a–z and 0–9, accents dropped. */
function nameParts(displayName: string): string[] {
  return displayName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

/** Username suggestion from a display name, e.g. "Hana Tesfaye" → hanatesfaye. */
export function suggestUsername(displayName: string): string {
  const joined = nameParts(displayName).join('').slice(0, 20);
  return USERNAME_RE.test(joined) ? joined : '';
}

/**
 * Up to three distinct, valid username ideas from a display name,
 * e.g. "Hana Tesfaye" → hanatesfaye, hana_tesfaye, hanat.
 */
export function usernameSuggestions(displayName: string): string[] {
  const parts = nameParts(displayName);
  const candidates = [suggestUsername(displayName)];
  if (parts.length > 1) {
    const first = parts[0];
    const last = parts[parts.length - 1];
    candidates.push(`${first}_${last}`, `${first}${last.charAt(0)}`, `${last}_${first}`);
  }
  return [...new Set(candidates)].filter((u) => USERNAME_RE.test(u)).slice(0, 3);
}
