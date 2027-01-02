"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/business/action-form";
import { attempt, managesEventMoney, pickShop, refreshDashboard, requireAccount } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { accountPath, isUuid } from "@/lib/business/paths";
import { shopAccountInput, ticketAccountInput } from "@/lib/business/payout-accounts";
import type { PayoutFields } from "@/lib/business/types";

/*
 * Payout accounts of a shop and for ticket sales. Everything in the arguments comes from the browser;
 * the backend checks the member's role on every call. Account numbers are never logged or sent back.
 */

const BROKEN = { error: "Something is off with this page. Reload it and try again." };

export async function addShopAccount(accountId: string, shopId: string, form: unknown): Promise<ActionState> {
  const account = await requireAccount(accountId);
  const shop = pickShop(account, shopId);
  if (!shop || shop.id !== shopId) return BROKEN;
  const settings = await attempt(() => api.shopPayoutSettings(shop.id));
  if (!settings.ok) return { error: settings.error };
  const built = shopAccountInput(form, settings.data.availableMethods);
  if (!built.ok) return { error: built.error };
  const saved = await attempt(() => api.addShopPayoutAccount(shop.id, built.input));
  if (!saved.ok) return { error: saved.error };
  refreshDashboard();
  redirect(accountPath(account.id, "money/accounts", { shop: account.shops.length > 1 ? shop.id : null, saved: "yes" }));
}

export async function addTicketAccount(accountId: string, form: unknown): Promise<ActionState> {
  const account = await requireAccount(accountId);
  const countryId = (form as { countryId?: unknown } | null)?.countryId;
  if (!managesEventMoney(account)) return BROKEN;
  if (!isUuid(countryId)) return { error: "Choose the country of the account." };
  const fields = await attempt(() => api.payoutFields(countryId));
  if (!fields.ok) return { error: fields.error };
  const built = ticketAccountInput(form, fields.data, account.businessAccountId);
  if (!built.ok) return { error: built.error };
  const saved = await attempt(() => api.addEventPayoutAccount(built.input));
  if (!saved.ok) return { error: saved.error };
  refreshDashboard();
  redirect(accountPath(account.id, "money/accounts", { saved: "yes" }));
}

/** What an account in this country needs; null when it can't be loaded. */
export async function loadPayoutFields(countryId: string): Promise<PayoutFields[] | null> {
  if (!isUuid(countryId)) return null;
  const fields = await attempt(() => api.payoutFields(countryId));
  return fields.ok ? fields.data : null;
}

export async function payFirst(shopId: string, payoutAccountId: string): Promise<ActionState> {
  return change(() => api.preferShopPayoutAccount(shopId, payoutAccountId));
}

export async function removeShopAccount(shopId: string, payoutAccountId: string): Promise<ActionState> {
  return change(() => api.removeShopPayoutAccount(shopId, payoutAccountId));
}

export async function removeTicketAccount(payoutAccountId: string): Promise<ActionState> {
  return change(() => api.removeEventPayoutAccount(payoutAccountId));
}

/** Also shows the newest state when it didn't work: a colleague may have changed it. */
async function change(call: () => Promise<unknown>): Promise<ActionState> {
  const done = await attempt(call);
  refreshDashboard();
  return done.ok ? {} : { error: done.error };
}

/** The payment company's page where a seller is set up. */
export async function openSetup(shopId: string): Promise<{ url?: string; error?: string }> {
  const link = await attempt(() => api.shopPaymentSetup(shopId));
  if (!link.ok) return { error: link.error };
  return /^https?:\/\//.test(link.data.url) ? { url: link.data.url } : { error: "That didn't work. Try again." };
}
