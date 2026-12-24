import type { PublicMatchmakingProfile } from "../types/matchmaking-types";

/** "Lisbon, Portugal" — only what the member chose to show. */
export function placeOf(
  profile: Pick<PublicMatchmakingProfile, "city" | "country">,
): string | null {
  return [profile.city, profile.country].filter(Boolean).join(", ") || null;
}

/** "Moon, 29" — the name with the age when it is known. */
export function nameWithAge(
  profile: Pick<PublicMatchmakingProfile, "displayName" | "age">,
): string {
  return profile.age ? `${profile.displayName}, ${profile.age}` : profile.displayName;
}

/** The facts line under a discovery card's photo: "165 cm · Nurse". */
export function factsLine(profile: PublicMatchmakingProfile): string | null {
  return (
    [profile.heightCm ? `${profile.heightCm} cm` : null, profile.occupation]
      .filter(Boolean)
      .join(" · ") || null
  );
}

/** What a screen reader says for the facts line; units read poorly. */
export function factsLabel(profile: PublicMatchmakingProfile): string | null {
  return (
    [profile.heightCm ? `${profile.heightCm} centimetres` : null, profile.occupation]
      .filter(Boolean)
      .join(", ") || null
  );
}

/** Their own words first; otherwise what they enjoy. */
export function blurbOf(profile: PublicMatchmakingProfile): string | null {
  const bio = profile.bio?.replace(/\s+/g, " ").trim();
  return bio || profile.interests?.slice(0, 5).join(" · ") || null;
}
