import { signedIn, viewerTimezone, type Account } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { draftFromEvent, hasStarted } from "@/lib/business/event-input";
import { timezones } from "@/lib/business/event-time";
import type { EventCategory, EventDetail, MyCommunity } from "@/lib/business/types";
import { EventForm } from "./event-form";
import { Card, Empty } from "./ui";

/** Loads what the event form needs: the communities to choose from, categories and the cover. */
export async function EventEditor({ account, stored }: { account: Account; stored: EventDetail | null }) {
  const mine = await signedIn(api.myCommunities);
  if (!stored && mine.length === 0) {
    return (
      <Card flush>
        <Empty title="Join a community first">Every event is organised in a community. Finish your profile in the Diasporum app, then come back here.</Empty>
      </Card>
    );
  }
  const countries = stored ? [stored.event.countryId] : [...new Set(mine.map((c) => c.destinationCountryId))];
  const [lists, coverUrl, timezone] = await Promise.all([
    signedIn(() => Promise.all(countries.map(api.eventCategories))),
    stored?.event.coverMediaId ? signedIn(() => api.eventCover(stored.event.id)) : null,
    viewerTimezone(),
  ]);
  const start = draftFromEvent(stored, { timezone, communityId: mine[0]?.communityId ?? "" });
  return (
    <EventForm
      // Starts again from what was saved after every save.
      key={stored ? JSON.stringify(start) : "new"}
      account={account.id}
      eventId={stored?.event.id ?? null}
      start={start}
      coverUrl={coverUrl}
      communities={withStored(mine, stored)}
      categories={withStoredCategory(lists.flat(), stored)}
      zones={timezones(start.timezone, timezone)}
      state={!stored || stored.event.status === "DRAFT" ? "draft" : hasStarted(stored.event, new Date()) ? "started" : "published"}
    />
  );
}

/** The event's communities stay in the list for a colleague who isn't a member of them. */
function withStored(mine: MyCommunity[], stored: EventDetail | null): MyCommunity[] {
  if (!stored) return mine;
  const { communityId, countryId } = stored.event;
  const organiser = communityId && stored.communityName ? [{ id: communityId, name: stored.communityName }] : [];
  const all = new Map(mine.map((c) => [c.communityId, c]));
  for (const c of [...organiser, ...stored.targetCommunities]) {
    if (!all.has(c.id)) all.set(c.id, { communityId: c.id, communityName: c.name, destinationCountryId: countryId });
  }
  return [...all.values()];
}

/** Each category once, and the event's own even when it is no longer used. */
function withStoredCategory(categories: EventCategory[], stored: EventDetail | null): EventCategory[] {
  return [...new Map([...(stored?.category ? [stored.category] : []), ...categories].map((c) => [c.id, c])).values()];
}
