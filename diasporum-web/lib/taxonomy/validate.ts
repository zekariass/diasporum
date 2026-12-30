/**
 * Input checks for the country-category forms, mirroring `TaxonomyAdminService` (slug and
 * category-code patterns, colour tokens, modules, name length). The backend remains the
 * authority. Imports only erased types: unit-tested directly by Node's test runner.
 */
import type { CategoryModule, CreateCategoryBody, UpdateCategoryBody } from "./types.ts";

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

export const NAME_MAX = 100;
export const DESCRIPTION_MAX = 500;
export const ICON_KEY_MAX = 60;
export const SORT_ORDER_MAX = 100000;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const CATEGORY_CODE_RE = /^[A-Z][A-Z0-9_]{0,59}$/;
export const MODULE_VALUES: readonly CategoryModule[] = ["FEED", "EVENT", "COMMUNITY_HELP"];
export const COLOR_VALUES: readonly string[] = [
  "slate", "blue", "green", "amber", "rose", "violet", "teal",
  "orange", "indigo", "pink", "cyan", "lime", "red", "purple",
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "Health & Wellbeing" → "health-wellbeing" (accents dropped), a starting point the admin can edit. */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The raw text fields shared by the create and edit forms. */
export interface CategoryFields {
  name: string;
  slug: string;
  description: string;
  colorToken: string;
  iconKey: string;
  sortOrder: string;
  modules: string[];
}

interface Common {
  name: string;
  slug: string;
  description: string;
  colorToken: string;
  iconKey: string;
  sortOrder: number;
  modules: CategoryModule[];
}

function checkCommon(f: CategoryFields): Checked<Common> {
  const name = f.name.trim();
  if (name === "" || name.length > NAME_MAX) return { ok: false, error: `Give the category a name of up to ${NAME_MAX} characters.` };

  const slug = f.slug.trim();
  if (!SLUG_RE.test(slug)) {
    return { ok: false, error: "The slug must be lower-case letters and digits separated by single hyphens, e.g. health-wellbeing." };
  }

  const description = f.description.trim();
  if (description.length > DESCRIPTION_MAX) return { ok: false, error: `The description can be up to ${DESCRIPTION_MAX} characters.` };

  const colorToken = f.colorToken.trim() || "slate";
  if (!COLOR_VALUES.includes(colorToken)) return { ok: false, error: "Choose one of the listed colours." };

  const iconKey = f.iconKey.trim();
  if (iconKey.length > ICON_KEY_MAX) return { ok: false, error: `The icon key can be up to ${ICON_KEY_MAX} characters.` };

  const sortText = f.sortOrder.trim();
  const sortOrder = sortText === "" ? 0 : Number(sortText);
  if (!/^\d*$/.test(sortText) || sortOrder > SORT_ORDER_MAX) {
    return { ok: false, error: `The sort order must be a whole number from 0 to ${SORT_ORDER_MAX}.` };
  }

  const modules = [...new Set(f.modules.map((m) => m.trim().toUpperCase()))] as CategoryModule[];
  if (modules.length === 0) return { ok: false, error: "Choose at least one place the category is used: feed, events or community help." };
  if (modules.some((m) => !MODULE_VALUES.includes(m))) return { ok: false, error: "Unknown module." };

  return { ok: true, value: { name, slug, description, colorToken, iconKey, sortOrder, modules } };
}

/** Create form: everything in `CategoryFields` plus the country and an optional, immutable category code. */
export function checkNewCategory(f: CategoryFields & { countryId: string; categoryCode: string }): Checked<CreateCategoryBody> {
  if (!UUID_RE.test(f.countryId)) return { ok: false, error: "Choose a country first." };
  const common = checkCommon(f);
  if (!common.ok) return common;
  const code = f.categoryCode.trim().toUpperCase();
  if (code !== "" && !CATEGORY_CODE_RE.test(code)) {
    return { ok: false, error: "The category code must be UPPER_SNAKE_CASE starting with a letter (up to 60 characters), e.g. HEALTH." };
  }
  const c = common.value;
  return {
    ok: true,
    value: {
      countryId: f.countryId,
      name: c.name,
      slug: c.slug,
      description: c.description === "" ? null : c.description,
      colorToken: c.colorToken,
      iconKey: c.iconKey === "" ? null : c.iconKey,
      sortOrder: c.sortOrder,
      modules: c.modules,
      categoryCode: code === "" ? null : code,
    },
  };
}

/**
 * Edit form. The backend keeps a field when it is absent, so a cleared description or icon key
 * is sent as an empty string (it is stored empty rather than left unchanged).
 */
export function checkCategoryUpdate(f: CategoryFields): Checked<UpdateCategoryBody> {
  const common = checkCommon(f);
  if (!common.ok) return common;
  const c = common.value;
  return {
    ok: true,
    value: {
      name: c.name,
      slug: c.slug,
      description: c.description,
      colorToken: c.colorToken,
      iconKey: c.iconKey,
      sortOrder: c.sortOrder,
      modules: c.modules,
    },
  };
}
