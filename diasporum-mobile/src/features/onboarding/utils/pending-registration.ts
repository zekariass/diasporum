/**
 * The register endpoint accepts only email + password, but the sign-up form
 * asks for a full name so onboarding can pre-fill the display name. The
 * name is held in memory for this app session only (never persisted) and
 * cleared once the profile is saved.
 */

let pendingName: string | null = null;

export function rememberRegistrationName(name: string): void {
  const trimmed = name.trim();
  pendingName = trimmed.length > 0 ? trimmed : null;
}

export function pendingRegistrationName(): string | null {
  return pendingName;
}

export function clearRegistrationName(): void {
  pendingName = null;
}

/** Username suggestion from a display name: lowercase a–z, 0–9 and _, 3–20 chars. */
export function suggestUsername(displayName: string): string {
  const base = displayName
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20)
    .replace(/_+$/g, '');
  return base.length >= 3 ? base : '';
}

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

/**
 * Up to three distinct, valid username ideas from a display name,
 * e.g. "Abel Tesfaye" → abel_tesfaye, abeltesfaye, abel_t.
 */
export function usernameSuggestions(displayName: string): string[] {
  const base = suggestUsername(displayName);
  if (!base) return [];
  const parts = base.split('_').filter(Boolean);
  const first = parts[0];
  const last = parts[parts.length - 1];
  const candidates = [base, parts.join('')];
  if (parts.length > 1) candidates.push(`${first}_${last.charAt(0)}`, `${last}_${first}`);
  return [...new Set(candidates)].filter((u) => USERNAME_RE.test(u)).slice(0, 3);
}
