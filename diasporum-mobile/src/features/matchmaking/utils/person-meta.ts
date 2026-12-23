import type { PublicMatchmakingProfile } from "../types/matchmaking-types";

const GENDER_SYMBOLS: Record<string, string> = { FEMALE: "♀", MALE: "♂" };

/** "Lisbon, Portugal" — only what the member chose to show. */
export function placeOf(
  profile: Pick<PublicMatchmakingProfile, "city" | "country">,
): string | null {
  return [profile.city, profile.country].filter(Boolean).join(", ") || null;
}

/** The facts line of a person row: "Lisbon · ♀ 29 · 165 cm · Nurse". */
export function metaLine(profile: PublicMatchmakingProfile): string {
  const age = [GENDER_SYMBOLS[profile.genderKey], profile.age]
    .filter(Boolean)
    .join(" ");
  return [
    profile.city || profile.country,
    age,
    profile.heightCm ? `${profile.heightCm} cm` : null,
    profile.occupation,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What a screen reader says for the facts line; symbols read poorly. */
export function metaLabel(profile: PublicMatchmakingProfile): string {
  return [
    placeOf(profile),
    profile.age ? `${profile.age} years old` : null,
    profile.heightCm ? `${profile.heightCm} centimetres` : null,
    profile.occupation,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Their own words first; otherwise what they enjoy. */
export function blurbOf(profile: PublicMatchmakingProfile): string | null {
  const bio = profile.bio?.replace(/\s+/g, " ").trim();
  return bio || profile.interests?.slice(0, 5).join(" · ") || null;
}
