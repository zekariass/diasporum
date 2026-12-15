/** The three choices about what everyone in Dating sees. */
import React from "react";

import type { MatchmakingProfileRequest } from "../types/matchmaking-types";
import { PrivacyNote, ToggleCard } from "./wizard-ui";

export type PrivacyChoices = Pick<
  MatchmakingProfileRequest,
  "photosPublic" | "showRealName" | "showCity"
>;

/** Shared wording, so setup, the profile editor and settings agree. */
export const PRIVACY_COPY = {
  photosPublic: {
    label: "Show my photos to everyone",
    on: "Anyone who sees your profile sees your photos and videos.",
    off: "People see your avatar. Matches can ask to swap photos with you.",
    noPhoto: "Add a photo first. Until then, people see your avatar.",
  },
  showRealName: {
    label: "Show my real name",
    on: "Your Diasporum name is shown instead of your nickname.",
    off: "Only your nickname is shown, also to your matches.",
  },
  showCity: {
    label: "Show my city",
    on: "Your city and country are shown.",
    off: "Only your country is shown.",
  },
} as const;

export function photosPublicHint(on: boolean, hasPhoto: boolean): string {
  const copy = PRIVACY_COPY.photosPublic;
  return !hasPhoto ? copy.noPhoto : on ? copy.on : copy.off;
}

export function PrivacyToggles({
  value,
  hasPhoto,
  onChange,
}: {
  value: PrivacyChoices;
  hasPhoto: boolean;
  onChange: (field: keyof PrivacyChoices, next: boolean) => void;
}) {
  return (
    <>
      <ToggleCard
        icon="images"
        label={PRIVACY_COPY.photosPublic.label}
        hint={photosPublicHint(value.photosPublic, hasPhoto)}
        value={value.photosPublic && hasPhoto}
        disabled={!hasPhoto}
        onChange={(next) => onChange("photosPublic", next)}
      />
      <ToggleCard
        icon="person"
        label={PRIVACY_COPY.showRealName.label}
        hint={PRIVACY_COPY.showRealName[value.showRealName ? "on" : "off"]}
        value={value.showRealName}
        onChange={(next) => onChange("showRealName", next)}
      />
      <ToggleCard
        icon="location"
        label={PRIVACY_COPY.showCity.label}
        hint={PRIVACY_COPY.showCity[value.showCity ? "on" : "off"]}
        value={value.showCity}
        onChange={(next) => onChange("showCity", next)}
      />
      <PrivacyNote>
        With private photos, a match can ask to swap. If you agree you both see
        each other’s photos, and only with that person.
      </PrivacyNote>
    </>
  );
}
