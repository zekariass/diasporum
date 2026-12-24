/**
 * Asks before a country change moves the home community. The server decides what
 * moves and when; this only explains it and collects a yes.
 */


import type { ApiClient } from "@/core/api/api-client";
import { createCommunityApi } from "../services/community-api";
import type { HomeMovePreview } from "../types/community-types";
import { appAlert } from "@/shared/components/alert-host";

function dayAndMonth(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long" });
}

export function moveMessage(move: HomeMovePreview): string {
  const from = move.currentHome?.name;
  const to = move.newHome?.name;
  const change =
    from && to
      ? `Home changes from ${from} to ${to}. Posting in ${from} will then need Premium.`
      : from
        ? `There\u2019s no community for those countries yet. You keep ${from}, but posting anywhere will need Premium until one opens.`
        : `${to} becomes your home community, where posting is free.`;
  return `${change} You can\u2019t change it again for ${move.cooldownDays} days.`;
}

/** Resolves true when saving may go ahead. */
export async function confirmCountryMove(
  client: ApiClient,
  countries: { originCountryId?: string; currentCountryId?: string },
): Promise<boolean> {
  const move = await createCommunityApi(client).previewMove(countries);
  if (!move.homeChanges) return true;
  if (!move.allowed) {
    const when = move.nextChangeAllowedAt
      ? ` You can change it again on ${dayAndMonth(move.nextChangeAllowedAt)}.`
      : "";
    appAlert(
      "You can\u2019t move your home yet",
      `Your home community can change once every ${move.cooldownDays} days.${when} Contact support if you picked the wrong country.`,
    );
    return false;
  }
  return new Promise((resolve) => {
    appAlert(
      "Move your home community?",
      moveMessage(move),
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "Move", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
