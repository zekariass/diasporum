import { getWorkspace, signedIn, type Account } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { draftFromProfile } from "@/lib/business/profile-input";
import type { Place, ProfileDetail } from "@/lib/business/types";
import { ProfileForm } from "./profile-form";
import { Card, Empty } from "./ui";

/** Loads what the profile form needs: categories, the communities to choose from and the photos. */
export async function ProfileEditor({ account, stored }: { account: Account; stored: ProfileDetail | null }) {
  // A new profile is listed where the person lives, as in the app.
  const countryId = stored?.business.countryId ?? (await getWorkspace()).countryId;
  if (!countryId) {
    return (
      <Card flush>
        <Empty title="Say where you live first">Businesses are listed by country. Set the country you live in on your profile in the Diasporum app, then come back here.</Empty>
      </Card>
    );
  }
  const [categories, communities, urls] = await Promise.all([
    signedIn(() => api.profileCategories(countryId)),
    signedIn(() => choices(countryId, stored)),
    signedIn(() => photoUrls(stored)),
  ]);
  const start = draftFromProfile(stored);
  const own = stored?.business.category;
  return (
    <ProfileForm
      // Starts again from what was saved after every save.
      key={stored ? JSON.stringify(start) : "new"}
      account={account.id}
      profileId={stored?.business.id ?? null}
      start={start}
      urls={urls}
      categories={own && !categories.some((c) => c.id === own.id) ? [own, ...categories] : categories}
      communities={communities}
      draft={stored?.business.status !== "PUBLISHED"}
    />
  );
}

/** The person's communities in that country, and the ones a colleague chose before. */
async function choices(countryId: string, stored: ProfileDetail | null): Promise<Place[]> {
  const mine = (await api.myCommunities()).filter((c) => c.destinationCountryId === countryId).map((c) => ({ id: c.communityId, name: c.communityName }));
  const { communityId, selectedCommunityIds } = stored?.business ?? { communityId: null, selectedCommunityIds: null };
  const others = [communityId, ...(selectedCommunityIds ?? [])].filter((id): id is string => id !== null && !mine.some((c) => c.id === id));
  return [...mine, ...await Promise.all(others.map(api.community))];
}

async function photoUrls(stored: ProfileDetail | null): Promise<Record<string, string>> {
  if (!stored) return {};
  const urls = await Promise.all(stored.media.map(async ({ mediaId }) => [mediaId, await api.profilePhoto(stored.business.id, mediaId)] as const));
  return Object.fromEntries(urls.filter((u): u is readonly [string, string] => u[1] !== null));
}
