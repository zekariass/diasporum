import assert from "node:assert/strict";
import { test } from "node:test";
import { buildProfileInput, draftFromProfile, parseProfileDraft, type ProfileDraft } from "./profile-input.ts";
import type { ProfileDetail } from "./types.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const stored: ProfileDetail = {
  business: {
    id: id(1), name: "Sheger Market", status: "PUBLISHED", countryId: id(2), visibilityScope: "COUNTRY", businessAccountId: null,
    category: { id: id(3), name: "Grocery shop" }, description: "Food from home", phone: "+44 20 7946 0000", email: null, websiteUrl: "https://sheger.example",
    communityId: null, averageRating: 4.5, reviewCount: 2, canManage: true, logoMediaId: id(10), selectedCommunityIds: null,
  },
  locations: [],
  media: [{ mediaId: id(10), role: "LOGO" }, { mediaId: id(11), role: "COVER" }, { mediaId: id(12), role: "GALLERY" }, { mediaId: id(13), role: "GALLERY" }],
};

const start = draftFromProfile(stored);
const typed: ProfileDraft = { ...draftFromProfile(null), name: " Sheger ", description: "Food", categoryId: id(3) };

function built(draft: ProfileDraft, from: ProfileDetail | null = stored) {
  const result = buildProfileInput(draft, from);
  assert.ok(result.ok, result.ok ? "" : result.error);
  return result;
}

const problem = (change: Partial<ProfileDraft>) => {
  const result = buildProfileInput({ ...typed, ...change }, null);
  return result.ok ? null : result.error;
};

test("a new profile is sent whole, with a full website address", () => {
  const { input, photos } = built({ ...typed, website: "sheger.example/shop" }, null);
  assert.deepEqual(input, {
    name: "Sheger", description: "Food", categoryId: id(3), phone: "", email: "", websiteUrl: "https://sheger.example/shop", visibilityScope: "COUNTRY",
  });
  assert.equal(photos, null);
});

test("only what changed is sent", () => {
  assert.deepEqual(built(start), { ok: true, input: {}, photos: null });
  assert.deepEqual(built({ ...start, phone: "", name: "Sheger" }).input, { name: "Sheger", phone: "" });
  assert.deepEqual(built({ ...start, audience: "SELECTED_COMMUNITIES", communityIds: [id(5), id(5)] }).input, {
    visibilityScope: "SELECTED_COMMUNITIES", selectedCommunityIds: [id(5)],
  });
  const chosen = { ...stored, business: { ...stored.business, visibilityScope: "SELECTED_COMMUNITIES", selectedCommunityIds: [id(5), id(6)] } };
  assert.deepEqual(built({ ...draftFromProfile(chosen), communityIds: [id(6), id(5)] }, chosen).input, {});
});

test("what is missing or wrong is said", () => {
  assert.match(problem({ name: " " }) ?? "", /name/);
  assert.equal(problem({ categoryId: "" }), "Choose a category.");
  assert.match(problem({ phone: "call me" }) ?? "", /phone/);
  assert.match(problem({ email: "hello@example" }) ?? "", /email/);
  for (const website of ["javascript:alert(1)", "ftp://example.com", "https://", "my shop"]) assert.match(problem({ website }) ?? "", /website/, website);
  assert.equal(problem({ audience: "COMMUNITY" }), "Choose the community.");
  assert.equal(problem({ audience: "SELECTED_COMMUNITIES" }), "Choose at least one community.");
  assert.equal(problem({ audience: "EVERYONE" }), "Choose who can see the profile.");
});

test("photos are sent as a set when they change", () => {
  assert.deepEqual(built({ ...start, logo: "", photos: [id(13), id(12), id(14)] }).photos, { logo: null, cover: id(11), gallery: [id(13), id(12), id(14)] });
  const many = { ...typed, photos: Array.from({ length: 31 }, (_, i) => id(100 + i)) };
  assert.match(problem(many) ?? "", /30 photos/);
});

test("photos a colleague changed meanwhile stay as they left them", () => {
  // They took off 12 and added 20 while this form was open.
  const meanwhile = { ...stored, media: [...stored.media.filter((m) => m.mediaId !== id(12)), { mediaId: id(20), role: "GALLERY" }] };
  assert.equal(built(start, meanwhile).photos, null);
  assert.deepEqual(built({ ...start, photos: [id(12), id(13), id(14)] }, meanwhile).photos, { logo: id(10), cover: id(11), gallery: [id(13), id(14), id(20)] });
});

test("only a whole form is read", () => {
  assert.deepEqual(parseProfileDraft({ ...start, extra: 1 }), start);
  assert.equal(parseProfileDraft({ ...start, photos: ["../x"] }), null);
  assert.equal(parseProfileDraft({ ...start, name: 3 }), null);
  assert.equal(parseProfileDraft(null), null);
});
