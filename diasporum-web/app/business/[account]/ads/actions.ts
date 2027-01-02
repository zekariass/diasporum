"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/business/action-form";
import { attempt, refreshDashboard, requireAccount, requireCampaign, type Outcome } from "@/lib/business/access";
import { buildAdInput, editableAd, parseAdDraft, type AdSource } from "@/lib/business/ad-input";
import * as api from "@/lib/business/api";
import { accountPath, isUuid } from "@/lib/business/paths";
import type { Place } from "@/lib/business/types";

/*
 * Ad changes. Everything in the arguments comes from the browser: ids are checked before they reach
 * a URL (lib/business/api.ts) and the backend checks the member's rights, and every amount, itself.
 */

const BROKEN = { error: "Something is off with this page. Reload it and try again." };

/** Saves the form, and sends the ad for review if asked. Opens the ad when it is saved. */
export async function saveAd(target: { account: string; campaignId: string | null; source: AdSource }, form: unknown, send: boolean): Promise<ActionState> {
  const account = await requireAccount(target.account);
  const draft = parseAdDraft(form);
  if (!draft) return BROKEN;
  const campaign = target.campaignId === null ? null : await requireCampaign(account, target.campaignId);
  const ad = campaign && editableAd(campaign);
  if (campaign && !ad) return { error: "This ad can't be changed here any more. Reload the page." };
  const source = ad ? { type: ad.sourceType, id: ad.sourceId } : target.source;
  if (!isUuid(source?.id)) return BROKEN;

  const context = await attempt(() => Promise.all([api.adPricing(), api.adPlacements()]));
  if (!context.ok) return { error: context.error };
  const [pricing, placements] = context.data;
  const rate = pricing.rates.find((r) => r.chargeModel === "CPM");
  if (!rate) return { error: "Ads can't be bought in your country yet." };
  const built = buildAdInput(draft, {
    source, stored: campaign && ad ? { campaign, ad } : null, rate, placements, businessAccountId: account.businessAccountId, now: new Date(),
  });
  if (!built.ok) return { error: built.error };

  let id: string;
  if (campaign && ad) {
    id = campaign.id;
    const saved = await attempt(async () => {
      await api.updateCampaign(id, built.campaign);
      await api.updateCreative(ad.id, built.ad);
    });
    if (!saved.ok) return { error: saved.error };
  } else {
    const created = await attempt(() => api.createCampaign(built.campaign));
    if (!created.ok) return { error: created.error };
    id = created.data.id;
    const added = await attempt(() => api.addCreative(id, built.ad));
    if (!added.ok) {
      // Nothing may be left behind: the form is still open and saves a new one.
      await attempt(() => api.deleteCampaign(id));
      return { error: added.error };
    }
  }
  const sent = send ? await attempt(() => api.changeCampaign(id, "submit")) : null;
  refreshDashboard();
  // The ad is saved either way.
  redirect(accountPath(account.id, `ads/${id}`, sent === null ? { saved: "yes" } : sent.ok ? { saved: "sent" } : { unsent: sent.code ?? "UNKNOWN" }));
}

const CHANGES = ["submit", "withdraw", "pause", "resume", "cancel"] as const;

export async function changeAd(campaignId: string, change: (typeof CHANGES)[number]): Promise<ActionState> {
  if (!CHANGES.includes(change)) return BROKEN;
  const result = await attempt(() => api.changeCampaign(campaignId, change));
  refreshDashboard();
  return result.ok ? {} : { error: result.error };
}

export async function deleteAd(accountId: string, campaignId: string): Promise<ActionState> {
  const account = await requireAccount(accountId);
  const result = await attempt(() => api.deleteCampaign(campaignId));
  refreshDashboard();
  if (!result.ok) return { error: result.error };
  redirect(accountPath(account.id, "ads"));
}

/** Communities by name, for the audience of an ad. */
export async function findCommunities(search: string): Promise<Place[]> {
  const q = typeof search === "string" ? search.trim().slice(0, 100) : "";
  if (!q) return [];
  const found = await attempt(() => api.findCommunities(q));
  return found.ok ? found.data.map(({ id, name }) => ({ id, name })) : [];
}

/** Starts a payment and says where to go to make it. `key` stays the same when the same click is sent twice. */
export async function payForAd(campaignId: string, payment: { amountMinor: number; providerKey: string; key: string }): Promise<{ url?: string; error?: string }> {
  const { amountMinor, providerKey, key } = payment ?? {};
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || typeof providerKey !== "string" || !isUuid(key)) return BROKEN;
  const started: Outcome<{ status: string; details: { paymentUrl?: string } | null }> = await attempt(() =>
    api.startAdPayment(campaignId, { amountMinor, providerKey, idempotencyKey: `${key}:${providerKey}:${amountMinor}` }));
  if (!started.ok) return { error: started.error };
  const url = started.data.details?.paymentUrl;
  if (url && /^https?:\/\//.test(url)) return { url };
  // The same attempt was already paid, or its payment page has closed.
  return { error: started.data.status === "SUCCEEDED" ? "This is already paid. Reload the page." : "That payment page has closed. Reload the page and try again." };
}
