import assert from "node:assert/strict";
import { test } from "node:test";
import { describeError } from "../console/messages.ts";
import { TAXONOMY_MESSAGES } from "./messages.ts";
import { checkCategoryUpdate, checkNewCategory, slugify, type CategoryFields } from "./validate.ts";

const COUNTRY = "6f1c7a52-6a0e-4c43-9a43-2b1e7f6b3d10";

function fields(overrides: Partial<CategoryFields> = {}): CategoryFields {
  return {
    name: " Health & Wellbeing ",
    slug: "health-wellbeing",
    description: "",
    colorToken: "teal",
    iconKey: "",
    sortOrder: "",
    modules: ["FEED", "event"],
    ...overrides,
  };
}

test("slugify makes a backend-valid slug", () => {
  assert.equal(slugify("Health & Wellbeing"), "health-wellbeing");
  assert.equal(slugify("  Café -- Culture  "), "cafe-culture");
  assert.equal(slugify("!!!"), "");
});

test("checkNewCategory builds the create body", () => {
  const r = checkNewCategory({ ...fields(), countryId: COUNTRY, categoryCode: " health " });
  assert.deepEqual(r, {
    ok: true,
    value: {
      countryId: COUNTRY,
      name: "Health & Wellbeing",
      slug: "health-wellbeing",
      description: null,
      colorToken: "teal",
      iconKey: null,
      sortOrder: 0,
      modules: ["FEED", "EVENT"],
      categoryCode: "HEALTH",
    },
  });
});

test("checkNewCategory rejects what the backend rejects", () => {
  const base = { countryId: COUNTRY, categoryCode: "" };
  assert.equal(checkNewCategory({ ...fields(), ...base, countryId: "" }).ok, false);
  assert.equal(checkNewCategory({ ...fields({ name: "  " }), ...base }).ok, false);
  assert.equal(checkNewCategory({ ...fields({ name: "x".repeat(101) }), ...base }).ok, false);
  assert.equal(checkNewCategory({ ...fields({ slug: "Health" }), ...base }).ok, false);
  assert.equal(checkNewCategory({ ...fields({ slug: "health--wellbeing" }), ...base }).ok, false);
  assert.equal(checkNewCategory({ ...fields({ colorToken: "black" }), ...base }).ok, false);
  assert.equal(checkNewCategory({ ...fields({ modules: [] }), ...base }).ok, false);
  assert.equal(checkNewCategory({ ...fields({ modules: ["JOBS"] }), ...base }).ok, false);
  assert.equal(checkNewCategory({ ...fields({ sortOrder: "-1" }), ...base }).ok, false);
  assert.equal(checkNewCategory({ ...fields(), countryId: COUNTRY, categoryCode: "1HEALTH" }).ok, false);
});

test("a blank colour defaults to slate", () => {
  const r = checkNewCategory({ ...fields({ colorToken: "" }), countryId: COUNTRY, categoryCode: "" });
  assert.ok(r.ok);
  assert.equal(r.value.colorToken, "slate");
});

test("checkCategoryUpdate sends cleared optional fields as empty strings", () => {
  const r = checkCategoryUpdate(fields({ sortOrder: "20" }));
  assert.ok(r.ok);
  assert.equal(r.value.description, "");
  assert.equal(r.value.iconKey, "");
  assert.equal(r.value.sortOrder, 20);
  assert.ok(!("categoryCode" in r.value));
});

test("every taxonomy admin code has a specific message", () => {
  for (const code of [
    "INVALID_NAME",
    "INVALID_SLUG",
    "INVALID_COLOR_TOKEN",
    "INVALID_CATEGORY_CODE",
    "CATEGORY_CODE_IN_USE",
    "MODULES_REQUIRED",
    "INVALID_MODULE",
    "COUNTRY_NOT_FOUND",
    "CATEGORY_NOT_FOUND",
    "PLATFORM_ADMIN_REQUIRED",
  ]) {
    const text = describeError(TAXONOMY_MESSAGES, code, "raw backend text");
    assert.ok(!text.includes("raw backend text"), `${code} fell through to the raw message`);
  }
});
