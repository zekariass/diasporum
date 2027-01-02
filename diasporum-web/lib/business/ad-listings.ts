import "server-only";
import { isApiError } from "@/lib/api/types";
import type { CampaignView } from "@/lib/ads/types";
import { signedIn, type Account } from "./access";
import { audiencePlaces, type AdKind } from "./ads";
import * as api from "./api";

/** What an ad opens, as the ads pages need it. */
export interface AdListing {
  title: string;
  /** Where it can be opened; null when that isn't one country. */
  countryId: string | null;
  communityId: string | null;
  /** Why an ad for it can't run yet. */
  problem: string | null;
}

async function orNull<T>(call: () => Promise<T>): Promise<T | null> {
  try {
    return await call();
  } catch (e) {
    if (isApiError(e) && (e.status === 403 || e.status === 404)) return null;
    throw e;
  }
}

/** The listing when it belongs to the account, else null. */
export function findListing(account: Account, kind: AdKind, id: string): Promise<AdListing | null> {
  return signedIn(async () => {
    switch (kind.kind) {
      case "event": {
        const found = (await orNull(() => api.getEvent(id)))?.event;
        if (!found || found.businessAccountId !== account.businessAccountId) return null;
        const over = new Date(found.endsAt ?? found.startsAt) < new Date();
        return {
          title: found.title, countryId: found.countryId, communityId: null,
          problem: found.cancelledAt ? "This event is cancelled."
            : over ? "This event is over."
              : found.status !== "PUBLISHED" ? "This event isn't published yet. Publish it before you send the ad."
                : found.visibilityScope === "COUNTRY" ? null
                  : "Only some communities can see this event. Edit it and let all communities in the same country see it, then send the ad.",
        };
      }
      case "business": {
        const found = (await api.directoryProfiles(account.businessAccountId)).find((p) => p.id === id);
        if (!found) return null;
        return {
          title: found.name, countryId: found.countryId, communityId: null,
          problem: found.status !== "PUBLISHED" ? "This profile isn't published yet. Publish it in the app before you send the ad."
            : found.visibilityScope === "COUNTRY" ? null
              : "Only one community can see this profile. Let the whole country see it in the app, then send the ad.",
        };
      }
      case "product": {
        for (const shop of account.shops) {
          const found = await orNull(() => api.getProduct(shop.id, id));
          if (!found) continue;
          return {
            title: found.name, countryId: found.marketCountryIds[0] ?? shop.primaryMarketCountryId, communityId: null,
            problem: found.status === "PUBLISHED" ? null : "This product isn't on sale. Publish it before you send the ad.",
          };
        }
        return null;
      }
      case "post": {
        if (account.businessAccountId !== null) return null;
        const found = (await api.ownPosts()).find((p) => p.sourceId === id);
        return found ? { title: postTitle(found), countryId: null, communityId: found.communityId, problem: null } : null;
      }
    }
  });
}

export function postTitle(post: { title: string | null; body: string | null }): string {
  const line = post.title?.trim() || (post.body ?? "").split("\n").map((l) => l.trim()).find(Boolean) || "Post";
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
}

/** Names of the places the audiences of these campaigns mention; `all` for the form, which shows every one. */
export async function placeNames(campaigns: readonly CampaignView[], all = false): Promise<Map<string, string>> {
  const communities = new Set<string>();
  const countries = new Set<string>();
  for (const { targets } of campaigns) {
    if (all) {
      for (const t of targets) {
        if (t.communityId) communities.add(t.communityId);
        if (t.countryId) countries.add(t.countryId);
      }
    } else {
      const places = audiencePlaces(targets);
      places.communities.forEach((id) => communities.add(id));
      places.countries.forEach((id) => countries.add(id));
    }
  }
  return signedIn(async () => {
    const found = await Promise.all([
      ...[...communities].map((id) => orNull(() => api.community(id))),
      ...[...countries].map((id) => orNull(() => api.country(id))),
    ]);
    return new Map(found.flatMap((p) => (p ? [[p.id, p.name] as const] : [])));
  });
}
