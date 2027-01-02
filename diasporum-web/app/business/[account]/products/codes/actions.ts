"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/business/action-form";
import { attempt, pickShop, refreshDashboard, requireAccount, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { discountInput } from "@/lib/business/codes";
import { accountPath } from "@/lib/business/paths";

/* Discount codes of a shop. The backend checks the ids, the member's role and the rules of a code on every call. */

/** Makes the code and opens it. */
export async function createCode(target: { account: string; shopId: string }, form: unknown): Promise<ActionState> {
  const account = await requireAccount(target.account);
  const shop = pickShop(account, target.shopId);
  if (!shop || shop.id !== target.shopId) return { error: "Something is off with this page. Reload it and try again." };
  const market = await attempt(() => api.market(shop.primaryMarketCountryId));
  if (!market.ok) return { error: market.error };
  const built = discountInput(form, { currencyCode: market.data.defaultCurrency, timezone: await viewerTimezone(), now: new Date() });
  if (!built.ok) return { error: built.error };
  const made = await attempt(() => api.createDiscount(shop.id, built.input));
  if (!made.ok) return { error: made.error };
  refreshDashboard();
  redirect(accountPath(account.id, "products/codes", { shop: account.shops.length > 1 ? shop.id : null, open: made.data.id }));
}

const STATUS = { on: "ACTIVE", pause: "PAUSED", end: "CANCELLED" } as const;

export async function changeCode(shopId: string, codeId: string, change: keyof typeof STATUS): Promise<ActionState> {
  if (!Object.hasOwn(STATUS, change)) return { error: "Something is off with this page. Reload it and try again." };
  const done = await attempt(() => api.changeDiscount(shopId, codeId, STATUS[change]));
  refreshDashboard();
  return done.ok ? {} : { error: done.error };
}
