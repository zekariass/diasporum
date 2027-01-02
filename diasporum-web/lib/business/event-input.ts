import { fromLocal, toLocal } from "./event-time.ts";
import { isUuid, safeTimezone } from "./paths.ts";
import type { EventDetail } from "./types.ts";

/** Turns the event form into what the backend takes: a whole new event, or only what changed. */

export type EventMode = "IN_PERSON" | "ONLINE_EXTERNAL";

/** Who can see an event. Everything follows from the community that organises it. */
export const AUDIENCES = [
  { value: "COMMUNITY", label: "Your community", detail: "Only members of the community that organises it." },
  { value: "ORIGIN", label: "All communities from the same origin", detail: "Everyone from that community's origin country, wherever they live now." },
  { value: "COUNTRY", label: "All communities in the same country", detail: "Everyone who lives in that community's country, whatever their origin." },
  { value: "SELECTED_COMMUNITIES", label: "Communities you choose", detail: "Members of the communities you pick, and of the one that organises it." },
] as const;

export interface EventDraft {
  title: string;
  description: string;
  categoryId: string;
  /** The community that organises the event; fixed once it is saved. */
  communityId: string;
  audience: string;
  /** Only used when communities are chosen one by one. */
  communityIds: string[];
  /** Also shown to everyone on the website; only for a whole country. */
  onWebsite: boolean;
  mode: EventMode;
  place: string;
  link: string;
  /** Date and time fields, on the clock of `timezone`. */
  starts: string;
  ends: string;
  timezone: string;
  /** Most people who can say they are going; blank for no limit. */
  capacity: string;
  /** Media id; blank for none. */
  cover: string;
}

export function draftFromEvent(stored: EventDetail | null, start: { timezone: string; communityId: string }): EventDraft {
  if (!stored) {
    return {
      title: "", description: "", categoryId: "", communityId: start.communityId, audience: "COMMUNITY", communityIds: [], onWebsite: false,
      mode: "IN_PERSON", place: "", link: "", starts: "", ends: "", timezone: start.timezone, capacity: "", cover: "",
    };
  }
  const e = stored.event;
  const timezone = safeTimezone(e.timezone);
  return {
    title: e.title,
    description: e.description,
    categoryId: e.categoryId ?? "",
    communityId: e.communityId ?? "",
    audience: e.visibilityScope,
    communityIds: stored.targetCommunities.map((c) => c.id),
    onWebsite: e.publicListing,
    mode: e.eventMode === "ONLINE_EXTERNAL" ? "ONLINE_EXTERNAL" : "IN_PERSON",
    place: e.locationName ?? "",
    link: e.externalUrl ?? "",
    starts: toLocal(e.startsAt, timezone),
    ends: toLocal(e.endsAt, timezone),
    timezone,
    capacity: e.capacity === null ? "" : String(e.capacity),
    cover: e.coverMediaId ?? "",
  };
}

const TEXTS = ["title", "description", "categoryId", "communityId", "audience", "place", "link", "starts", "ends", "timezone", "capacity", "cover"] as const;

/** The form as it came from the browser, or null when it isn't one. */
export function parseEventDraft(form: unknown): EventDraft | null {
  if (typeof form !== "object" || form === null) return null;
  const f = form as Record<string, unknown>;
  if (TEXTS.some((key) => typeof f[key] !== "string") || typeof f.onWebsite !== "boolean") return null;
  if (f.mode !== "IN_PERSON" && f.mode !== "ONLINE_EXTERNAL") return null;
  if (!Array.isArray(f.communityIds) || f.communityIds.length > 200 || !f.communityIds.every(isUuid)) return null;
  const texts = Object.fromEntries(TEXTS.map((key) => [key, f[key] as string])) as Pick<EventDraft, (typeof TEXTS)[number]>;
  return { ...texts, onWebsite: f.onWebsite, mode: f.mode, communityIds: f.communityIds };
}

/** After that only the words, the cover and a higher limit can change. Drafts can still be moved. */
export function hasStarted(event: { status: string; startsAt: string }, now: Date): boolean {
  return event.status === "PUBLISHED" && new Date(event.startsAt) < now;
}

/** Like the backend: until the event is over, or for a day after the start when it has no end. */
export function canCancel(event: { status: string; cancelledAt: string | null; startsAt: string; endsAt: string | null }, now: Date): boolean {
  const over = event.endsAt ? new Date(event.endsAt).getTime() : new Date(event.startsAt).getTime() + 24 * 3_600_000;
  return event.status === "PUBLISHED" && !event.cancelledAt && now.getTime() < over;
}

type Result = { ok: true; input: Record<string, unknown> } | { ok: false; error: string };

const fail = (error: string): Result => ({ ok: false, error });
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

export function buildEventInput(draft: EventDraft, stored: EventDetail | null, now: Date): Result {
  const title = draft.title.trim();
  const description = draft.description.trim();
  if (!title || title.length > 200) return fail("Give the event a title of up to 200 characters.");
  if (!description || description.length > 12_000) return fail("Describe the event in up to 12,000 characters.");
  if (!isUuid(draft.categoryId)) return fail("Choose a category.");
  if (draft.cover && !isUuid(draft.cover)) return fail("Add the cover photo again.");

  const limit = draft.capacity.trim();
  if (limit && !/^[1-9]\d{0,6}$/.test(limit)) return fail("The limit must be a whole number of at least 1. Leave it empty for no limit.");
  const capacity = limit ? Number(limit) : null;
  const before = stored?.event.capacity ?? null;
  if (stored && before !== null && capacity === null) return fail("A limit can be changed but not taken away. Use a high number instead.");

  const words = { title, description };
  if (stored && hasStarted(stored.event, now)) {
    if (before !== null && capacity !== null && capacity < before) return fail("The event has started, so the limit can only go up.");
    return { ok: true, input: changes(stored, { ...words, capacity }, draft.cover) };
  }

  const timezone = safeTimezone(draft.timezone);
  if (timezone !== draft.timezone) return fail("Choose the timezone of the event.");
  const startsAt = fromLocal(draft.starts, timezone);
  const endsAt = draft.ends ? fromLocal(draft.ends, timezone) : null;
  if (!startsAt) return fail("Say when the event starts.");
  if (draft.ends && !endsAt) return fail("The end isn't a complete date and time.");
  if (endsAt && endsAt <= startsAt) return fail("The event must end after it starts.");

  const place = draft.place.trim();
  const link = draft.link.trim();
  if (draft.mode === "IN_PERSON" && !place) return fail("Say where the event is.");
  if (place.length > 200) return fail("The place can have up to 200 characters.");
  if (draft.mode === "ONLINE_EXTERNAL" && !/^https?:\/\/.+/i.test(link)) return fail("Add the link people join with. It starts with https://.");
  if (link.length > 2000) return fail("The link is too long.");

  if (!AUDIENCES.some((a) => a.value === draft.audience)) return fail("Choose who can see the event.");
  const chosen = draft.audience === "SELECTED_COMMUNITIES";
  const communityIds = [...new Set(draft.communityIds)];
  if (chosen && communityIds.length === 0) return fail("Choose at least one community.");
  const publicListing = draft.audience === "COUNTRY" && draft.onWebsite;

  const fields = {
    ...words, categoryId: draft.categoryId, eventMode: draft.mode, visibilityScope: draft.audience, timezone, capacity,
    ...(draft.mode === "IN_PERSON" ? { locationName: place } : { externalUrl: link }),
  };
  if (!stored) {
    if (!isUuid(draft.communityId)) return fail("Choose the community that organises the event.");
    if (startsAt <= now.toISOString()) return fail("The start must be in the future.");
    return {
      ok: true,
      input: {
        ...fields, communityId: draft.communityId, communityIds: chosen ? communityIds : null, startsAt, endsAt, publicListing,
        coverMediaId: draft.cover || null,
      },
    };
  }

  const old = draftFromEvent(stored, { timezone, communityId: "" });
  const input = changes(stored, fields, draft.cover);
  // Compared as typed: a stored time may have seconds, which the field doesn't show.
  const moved = timezone !== stored.event.timezone;
  if (moved || draft.starts !== old.starts) input.startsAt = startsAt;
  if (draft.ends ? moved || draft.ends !== old.ends : false) input.endsAt = endsAt;
  if (!draft.ends && old.ends) input.clearEndsAt = true;
  if ((input.startsAt || input.endsAt || input.clearEndsAt) && startsAt <= now.toISOString()) return fail("The start must be in the future.");
  if (chosen && (old.audience !== draft.audience || !sameSet(communityIds, old.communityIds))) input.communityIds = communityIds;
  // Any other audience takes the event off the website by itself.
  if (draft.audience === "COUNTRY" && publicListing !== old.onWebsite) input.publicListing = publicListing;
  return { ok: true, input };
}

/** Only what differs: the backend keeps everything it isn't sent. */
function changes(stored: EventDetail, fields: Record<string, string | number | null>, cover: string): Record<string, unknown> {
  const before = stored.event as unknown as Record<string, unknown>;
  const input: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== null && value !== (before[key] ?? null)) input[key] = value;
  }
  if (cover !== (stored.event.coverMediaId ?? "")) {
    if (cover) input.coverMediaId = cover;
    else input.clearCover = true;
  }
  return input;
}
