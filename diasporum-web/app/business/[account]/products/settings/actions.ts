"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/business/action-form";
import { attempt, pickShop, refreshDashboard, requireAccount, type Account } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { accountPath } from "@/lib/business/paths";
import { areaInput, communitiesInput, dispatchInput, findMethod, methodInput, ruleText, shopInput, shopRule } from "@/lib/business/shop-settings";
import type { SellerShop } from "@/lib/business/types";

/* Settings of a shop. Everything in the arguments comes from the browser; the backend checks the member's role on every call. */

export interface ShopTarget {
  account: string;
  shopId: string;
}

const BROKEN: ActionState = { error: "Something is off with this page. Reload it and try again." };

async function shopOf(target: ShopTarget): Promise<{ account: Account; shop: SellerShop } | null> {
  const account = await requireAccount(target.account);
  const shop = pickShop(account, target.shopId);
  return shop && shop.id === target.shopId ? { account, shop } : null;
}

/** Opens a settings page after saving. */
function open({ account, shop }: { account: Account; shop: SellerShop }, saved: string, page = ""): never {
  refreshDashboard();
  redirect(accountPath(account.id, `products/settings${page}`, { shop: account.shops.length > 1 ? shop.id : null, saved }));
}

export async function pauseShop(shopId: string): Promise<ActionState> {
  return move(shopId, "pause");
}

/** Sends the shop for review, or opens a paused one again. */
export async function openShop(shopId: string): Promise<ActionState> {
  return move(shopId, "submit");
}

async function move(shopId: string, to: "pause" | "submit"): Promise<ActionState> {
  const done = await attempt(() => api.moveShop(shopId, to));
  refreshDashboard();
  return done.ok ? {} : { error: done.error };
}

/** Saves only what changed: any change to these sends an open shop back for review. */
export async function saveDetails(target: ShopTarget, form: unknown): Promise<ActionState> {
  const at = await shopOf(target);
  if (!at) return BROKEN;
  const stored = await attempt(() => api.shopDetail(at.shop.id));
  if (!stored.ok) return { error: stored.error };
  const built = shopInput(form, stored.data);
  if (!built.ok) return { error: built.error };
  const { text, media } = built;
  const saved = await attempt(async () => {
    if (text) await api.updateShop(at.shop.id, text);
    if (media) await api.updateShopMedia(at.shop.id, media);
  });
  if (!saved.ok) {
    refreshDashboard();
    return { error: saved.error };
  }
  open(at, "details");
}

export async function saveDispatch(target: ShopTarget, form: unknown): Promise<ActionState> {
  const at = await shopOf(target);
  if (!at) return BROKEN;
  const built = dispatchInput(form);
  if (!built.ok) return { error: built.error };
  const saved = await attempt(async () => {
    await api.updateDispatch(at.shop.id, built.input);
    const { shop } = await api.shopDetail(at.shop.id);
    if (shop.showOriginTown !== built.showTown) {
      await api.updateShop(at.shop.id, { name: shop.name, description: shop.description, showOriginTown: built.showTown });
    }
  });
  if (!saved.ok) return { error: saved.error };
  open(at, "yes");
}

/** Saves a delivery area. A new one goes on to its first way to deliver. */
export async function saveArea(target: ShopTarget, zoneId: string | null, form: unknown): Promise<ActionState> {
  const at = await shopOf(target);
  if (!at) return BROKEN;
  const built = areaInput(form);
  if (!built.ok) return { error: built.error };
  const saved = await attempt(() => api.saveZone(at.shop.id, zoneId, built.input));
  if (!saved.ok) return { error: saved.error };
  open(at, "yes", zoneId === null ? `/delivery/${saved.data.id}/new` : "");
}

export async function deleteArea(shopId: string, zoneId: string): Promise<ActionState> {
  return remove(() => api.deleteZone(shopId, zoneId));
}

export async function saveMethod(target: ShopTarget, zoneId: string, methodId: string | null, form: unknown): Promise<ActionState> {
  const at = await shopOf(target);
  if (!at) return BROKEN;
  const context = await attempt(() => Promise.all([api.shippingConfig(at.shop.id), api.market(at.shop.primaryMarketCountryId)]));
  if (!context.ok) return { error: context.error };
  const [{ zones }, market] = context.data;
  const stored = methodId === null ? null : findMethod(zones, zoneId, methodId);
  if (methodId !== null && !stored) return { error: "This way to deliver no longer exists." };
  const built = methodInput(form, stored?.currencyCode ?? market.defaultCurrency);
  if (!built.ok) return { error: built.error };
  const saved = await attempt(() => api.saveMethod(at.shop.id, zoneId, methodId, built.input));
  if (!saved.ok) return { error: saved.error };
  open(at, "yes");
}

export async function deleteMethod(shopId: string, methodId: string): Promise<ActionState> {
  return remove(() => api.deleteMethod(shopId, methodId));
}

async function remove(call: () => Promise<void>): Promise<ActionState> {
  const done = await attempt(call);
  if (!done.ok) return { error: done.error };
  refreshDashboard();
  return {};
}

export async function saveCommunities(target: ShopTarget, form: unknown): Promise<ActionState> {
  const at = await shopOf(target);
  if (!at) return BROKEN;
  const built = communitiesInput(form);
  if (!built.ok) return { error: built.error };
  const saved = await attempt(() => api.saveShopCommunities(at.shop.id, built.input));
  if (!saved.ok) return { error: saved.error };
  open(at, "yes");
}

export async function saveRule(target: ShopTarget, slug: string, form: unknown): Promise<ActionState> {
  const at = await shopOf(target);
  const rule = shopRule(slug);
  if (!at || !rule) return BROKEN;
  const built = ruleText(form);
  if (!built.ok) return { error: built.error };
  const saved = await attempt(() => api.updateShopPolicy(at.shop.id, rule.type, built.text));
  if (!saved.ok) return { error: saved.error };
  open(at, "yes");
}
