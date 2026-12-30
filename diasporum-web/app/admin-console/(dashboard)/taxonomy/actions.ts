"use server";

import { refresh } from "next/cache";
import { guardedCall } from "@/lib/console/action";
import type { FinanceState } from "@/lib/shop-finance/state";
import {
  createCountryCategory,
  getCountryCategories,
  setCountryCategoryActive,
  updateCountryCategory,
} from "@/lib/taxonomy/api";
import { TAXONOMY_MESSAGES } from "@/lib/taxonomy/messages";
import { checkCategoryUpdate, checkNewCategory, type CategoryFields } from "@/lib/taxonomy/validate";

/*
 * Country-category admin actions. `/admin/taxonomy/**` requires PLATFORM_ADMIN on the backend
 * (the bearer is the caller's own session), which also audits every change.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "");
}

function fields(formData: FormData): CategoryFields {
  return {
    name: text(formData, "name"),
    slug: text(formData, "slug"),
    description: text(formData, "description"),
    colorToken: text(formData, "colorToken"),
    iconKey: text(formData, "iconKey"),
    sortOrder: text(formData, "sortOrder"),
    modules: formData.getAll("modules").map(String),
  };
}

const guarded = <T,>(call: () => Promise<T>) => guardedCall(TAXONOMY_MESSAGES, call);

/**
 * The slug is unique per country, but the backend answers a duplicate with a 500 (the unique
 * index, not a checked error), so the console checks it first.
 */
async function slugTaken(countryId: string, slug: string, exceptId: string | null): Promise<boolean> {
  const existing = await getCountryCategories(countryId);
  return existing.some((c) => c.slug === slug && c.id !== exceptId);
}

export async function createCategoryAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const checked = checkNewCategory({
    ...fields(formData),
    countryId: text(formData, "countryId"),
    categoryCode: text(formData, "categoryCode"),
  });
  if (!checked.ok) return { error: checked.error };
  const body = checked.value;

  const result = await guarded(async () => {
    if (await slugTaken(body.countryId, body.slug, null)) return null;
    return createCountryCategory(body);
  });
  if (!result.ok) return { error: result.error };
  if (result.data === null) return { error: `Another category of this country already uses the slug "${body.slug}".` };
  refresh();
  return { done: `Category "${body.name}" created and active.` };
}

export async function updateCategoryAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = text(formData, "id");
  const countryId = text(formData, "countryId");
  if (!UUID_RE.test(id) || !UUID_RE.test(countryId)) return { error: "Invalid category." };
  const checked = checkCategoryUpdate(fields(formData));
  if (!checked.ok) return { error: checked.error };
  const body = checked.value;

  const result = await guarded(async () => {
    if (body.slug && (await slugTaken(countryId, body.slug, id))) return null;
    return updateCountryCategory(id, body);
  });
  if (!result.ok) return { error: result.error };
  if (result.data === null) return { error: `Another category of this country already uses the slug "${body.slug}".` };
  refresh();
  return { done: "Category saved." };
}

export async function setCategoryActiveAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = text(formData, "id");
  const active = text(formData, "active");
  if (!UUID_RE.test(id) || (active !== "true" && active !== "false")) return { error: "Invalid category." };

  const result = await guarded(() => setCountryCategoryActive(id, active === "true"));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: active === "true" ? "Category switched on." : "Category switched off." };
}
