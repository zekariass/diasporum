"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/business/action-form";
import { attempt, refreshDashboard, requireAccount } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { buildLocationInput, parseLocationDraft } from "@/lib/business/location-input";
import { accountPath } from "@/lib/business/paths";
import { buildProfileInput, parseProfileDraft } from "@/lib/business/profile-input";

/*
 * Changes to a directory profile. Everything in the arguments comes from the browser: ids are checked
 * before they reach a URL (lib/business/api.ts) and the backend checks the member's rights on every call.
 */

const BROKEN = { error: "Something is off with this page. Reload it and try again." };

/** Saves the form, and publishes the profile if asked. Opens the profile when it worked. */
export async function saveProfile(target: { account: string; profileId: string | null }, form: unknown, publish: boolean): Promise<ActionState> {
  const account = await requireAccount(target.account);
  const draft = parseProfileDraft(form);
  if (!draft) return BROKEN;
  const { profileId } = target;
  const context = await attempt(async () => (profileId === null ? null : api.getProfile(profileId)));
  if (!context.ok) return { error: context.error };
  const built = buildProfileInput(draft, context.data);
  if (!built.ok) return { error: built.error };

  let id = profileId;
  const changed = Object.keys(built.input).length > 0;
  if (id === null) {
    const created = await attempt(() => api.createProfile({ ...built.input, businessAccountId: account.businessAccountId }));
    if (!created.ok) return { error: created.error };
    id = created.data.id;
  } else if (changed) {
    const saved = await attempt(() => api.updateProfile(profileId as string, built.input));
    if (!saved.ok) return { error: saved.error };
  }
  const open = id;
  const photos = built.photos && await attempt(() => api.saveProfilePhotos(open, built.photos));
  // The words of an existing profile are saved by now and can be sent again; a new one must not be made twice.
  if (photos && !photos.ok && profileId !== null) {
    refreshDashboard();
    return { error: changed ? `The photos weren't saved, the rest was. ${photos.error}` : photos.error };
  }
  const published = publish ? await attempt(() => api.changeProfile(open, "publish")) : null;
  refreshDashboard();
  redirect(accountPath(account.id, "directory", {
    profile: open,
    saved: photos && !photos.ok ? "nophotos" : published === null ? (changed || photos ? "yes" : null) : published.ok ? "published" : "unpublished",
  }));
}

export async function changeProfile(profileId: string, to: "publish" | "unpublish"): Promise<ActionState> {
  const result = await attempt(() => api.changeProfile(profileId, to === "publish" ? "publish" : "unpublish"));
  refreshDashboard();
  return result.ok ? {} : { error: result.error };
}

/** Adds a location (`locationId` null) or changes one, with its opening hours. */
export async function saveLocation(target: { account: string; profileId: string; locationId: string | null }, form: unknown): Promise<ActionState> {
  const account = await requireAccount(target.account);
  const draft = parseLocationDraft(form);
  if (!draft) return BROKEN;
  const { profileId, locationId } = target;
  const context = await attempt(() => api.getProfile(profileId));
  if (!context.ok) return { error: context.error };
  const stored = locationId === null ? null : context.data.locations.find((l) => l.id === locationId);
  if (stored === undefined) return { error: "This location no longer exists. Reload the page." };
  const built = buildLocationInput(draft, stored);
  if (!built.ok) return { error: built.error };
  const saved = await attempt(() => (stored ? api.updateLocation(profileId, stored.id, built.input) : api.createLocation(profileId, built.input)));
  if (!saved.ok) return { error: saved.error };
  refreshDashboard();
  redirect(accountPath(account.id, "directory", { profile: profileId, saved: stored ? "yes" : "location" }));
}

/** Posts or changes the public reply to a review. `answered`: it has one, so a blank text takes it away. */
export async function replyToReview(profileId: string, reviewId: string, answered: boolean, _state: ActionState, form: FormData): Promise<ActionState> {
  const text = String(form.get("reply") ?? "").trim();
  if (!text && !answered) return { error: "Write a reply first." };
  if (text.length > 4000) return { error: "A reply can have up to 4,000 characters." };
  const result = await attempt(() => api.replyToReview(profileId, reviewId, text));
  if (!result.ok) return { error: result.error };
  refreshDashboard();
  return {};
}
