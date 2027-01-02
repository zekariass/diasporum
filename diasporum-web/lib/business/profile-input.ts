import { isUuid } from "./paths.ts";
import type { ProfileDetail } from "./types.ts";

/** Turns the directory profile form into what the backend takes: a whole new profile, or only what changed. */

export const PROFILE_AUDIENCES = [
  { value: "COUNTRY", label: "Everyone in the country", detail: "Anyone looking for a business there." },
  { value: "COMMUNITY", label: "One community", detail: "Only members of a community you belong to." },
  { value: "SELECTED_COMMUNITIES", label: "Communities you choose", detail: "Members of any of the communities you pick." },
] as const;

/** The logo and the cover count too. */
export const MAX_PHOTOS = 30;

export interface ProfileDraft {
  name: string;
  description: string;
  categoryId: string;
  phone: string;
  email: string;
  website: string;
  audience: string;
  /** Used for one community. */
  communityId: string;
  /** Used for communities chosen one by one. */
  communityIds: string[];
  /** Media ids; blank for none. */
  logo: string;
  cover: string;
  photos: string[];
  /** Every photo the profile had when the form was opened. */
  seen: string[];
}

export function draftFromProfile(stored: ProfileDetail | null): ProfileDraft {
  if (!stored) {
    return {
      name: "", description: "", categoryId: "", phone: "", email: "", website: "", audience: "COUNTRY", communityId: "", communityIds: [],
      logo: "", cover: "", photos: [], seen: [],
    };
  }
  const b = stored.business;
  const withRole = (role: string) => stored.media.filter((m) => m.role === role).map((m) => m.mediaId);
  return {
    name: b.name,
    description: b.description,
    categoryId: b.category?.id ?? "",
    phone: b.phone ?? "",
    email: b.email ?? "",
    website: b.websiteUrl ?? "",
    audience: b.visibilityScope,
    communityId: b.communityId ?? "",
    communityIds: b.selectedCommunityIds ?? [],
    logo: withRole("LOGO")[0] ?? "",
    cover: withRole("COVER")[0] ?? "",
    photos: withRole("GALLERY"),
    seen: stored.media.map((m) => m.mediaId),
  };
}

const TEXTS = ["name", "description", "categoryId", "phone", "email", "website", "audience", "communityId", "logo", "cover"] as const;
const LISTS = ["communityIds", "photos", "seen"] as const;

/** The form as it came from the browser, or null when it isn't one. */
export function parseProfileDraft(form: unknown): ProfileDraft | null {
  if (typeof form !== "object" || form === null) return null;
  const f = form as Record<string, unknown>;
  if (TEXTS.some((key) => typeof f[key] !== "string")) return null;
  if (LISTS.some((key) => !Array.isArray(f[key]) || f[key].length > 200 || !f[key].every(isUuid))) return null;
  return Object.fromEntries([...TEXTS, ...LISTS].map((key) => [key, f[key]])) as unknown as ProfileDraft;
}

/** Same patterns as the backend. */
const PHONE = /^\+?[0-9][0-9 ()-]{6,24}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WEBSITE = /^https?:\/\/[^\s/?#@]+(?:[/?#]\S*)?$/i;

export const PHONE_PROBLEM = "The phone number can have digits, spaces, brackets and dashes, and start with +.";
export const validPhone = (phone: string) => phone === "" || PHONE.test(phone);

/** "example.com" → "https://example.com"; anything with its own scheme stays as it is. */
function website(typed: string): string {
  const text = typed.trim();
  return text && !/^[a-z][a-z0-9+.-]*:/i.test(text) ? `https://${text}` : text;
}

export interface PhotoSet {
  logo: string | null;
  cover: string | null;
  gallery: string[];
}

type Result = { ok: true; input: Record<string, unknown>; photos: PhotoSet | null } | { ok: false; error: string };

const fail = (error: string): Result => ({ ok: false, error });
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** `input` has only what differs from `stored`; `photos` is null when they stay as they are. */
export function buildProfileInput(draft: ProfileDraft, stored: ProfileDetail | null): Result {
  const name = draft.name.trim();
  const description = draft.description.trim();
  const phone = draft.phone.trim();
  const email = draft.email.trim();
  const websiteUrl = website(draft.website);
  if (!name || name.length > 180) return fail("Give the business a name of up to 180 characters.");
  if (!isUuid(draft.categoryId)) return fail("Choose a category.");
  if (!description || description.length > 8000) return fail("Describe the business in up to 8,000 characters.");
  if (!validPhone(phone)) return fail(PHONE_PROBLEM);
  if (email && (email.length > 320 || !EMAIL.test(email))) return fail("The email address isn't complete.");
  if (websiteUrl && (websiteUrl.length > 2000 || !WEBSITE.test(websiteUrl) || !/^[^/]+\/\/[^/?#]*\./.test(websiteUrl))) {
    return fail("The website isn't a complete address, such as https://example.com.");
  }
  if (!PROFILE_AUDIENCES.some((a) => a.value === draft.audience)) return fail("Choose who can see the profile.");
  const communityIds = [...new Set(draft.communityIds)];
  if (draft.audience === "COMMUNITY" && !isUuid(draft.communityId)) return fail("Choose the community.");
  if (draft.audience === "SELECTED_COMMUNITIES" && communityIds.length === 0) return fail("Choose at least one community.");

  const photos = photoSet(draft, stored);
  if (photos === "broken") return fail("Add the photos again.");
  if (photos && photos.gallery.length + (photos.logo ? 1 : 0) + (photos.cover ? 1 : 0) > MAX_PHOTOS) {
    return fail(`A profile can have ${MAX_PHOTOS} photos, with the logo and the cover.`);
  }

  const fields = { name, description, categoryId: draft.categoryId, phone, email, websiteUrl };
  const audience = {
    visibilityScope: draft.audience,
    ...(draft.audience === "COMMUNITY" ? { communityId: draft.communityId } : {}),
    ...(draft.audience === "SELECTED_COMMUNITIES" ? { selectedCommunityIds: communityIds } : {}),
  };
  if (!stored) return { ok: true, input: { ...fields, ...audience }, photos };

  const b = stored.business;
  const before = { name: b.name, description: b.description, categoryId: b.category?.id ?? "", phone: b.phone ?? "", email: b.email ?? "", websiteUrl: b.websiteUrl ?? "" };
  // Blank takes a phone number, email or website away; what isn't sent stays.
  const input: Record<string, unknown> = Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => value !== before[key as keyof typeof before]));
  const sameAudience = draft.audience === b.visibilityScope
    && (draft.audience !== "COMMUNITY" || draft.communityId === b.communityId)
    && (draft.audience !== "SELECTED_COMMUNITIES" || sameSet(communityIds, b.selectedCommunityIds ?? []));
  return { ok: true, input: sameAudience ? input : { ...input, ...audience }, photos };
}

/** Photos a colleague added or took off while the form was open are kept that way. */
function photoSet(draft: ProfileDraft, stored: ProfileDetail | null): PhotoSet | "broken" | null {
  if ([draft.logo, draft.cover].some((id) => id && !isUuid(id))) return "broken";
  const now = stored?.media.map((m) => m.mediaId) ?? [];
  const keep = (id: string) => id !== "" && (now.includes(id) || !draft.seen.includes(id));
  const chosen = [draft.logo, draft.cover, ...draft.photos].filter(keep);
  if (new Set(chosen).size < chosen.length) return "broken";
  const added = now.filter((id) => !draft.seen.includes(id) && !chosen.includes(id));
  const next = {
    logo: keep(draft.logo) ? draft.logo : null,
    cover: keep(draft.cover) ? draft.cover : null,
    gallery: [...draft.photos.filter(keep), ...added],
  };
  const old = draftFromProfile(stored);
  const same = (next.logo ?? "") === old.logo && (next.cover ?? "") === old.cover && next.gallery.join() === old.photos.join();
  return same ? null : next;
}
