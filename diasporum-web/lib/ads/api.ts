import "server-only";
import { apiFetch } from "@/lib/api/server";
import type { BoostPackView, CampaignView, ChargeModel, LedgerEntryView, NetworkFillSetting, RateCardView } from "./types";

/** `AdsAdminController` — `/api/v1/admin/ads/**`. PLATFORM_ADMIN is enforced by the backend. */

export async function getReviewQueue(): Promise<CampaignView[]> {
  return (await apiFetch<{ items: CampaignView[] }>("/admin/ads/review-queue")).items;
}

export function getCampaign(id: string): Promise<CampaignView> {
  return apiFetch<CampaignView>(`/admin/ads/campaigns/${encodeURIComponent(id)}`);
}

export async function getCampaignLedger(id: string): Promise<LedgerEntryView[]> {
  return (await apiFetch<{ items: LedgerEntryView[] }>(`/admin/ads/campaigns/${encodeURIComponent(id)}/ledger`)).items;
}

/** Approves the campaign and its pending creatives → ACTIVE if funded, else PENDING_PAYMENT. */
export function approveCampaign(id: string): Promise<CampaignView> {
  return apiFetch<CampaignView>(`/admin/ads/campaigns/${encodeURIComponent(id)}/approve`, { method: "POST" });
}

/** Rejects the campaign and its pending creatives with an advertiser-visible reason. */
export function rejectCampaign(id: string, reason: string): Promise<CampaignView> {
  return apiFetch<CampaignView>(`/admin/ads/campaigns/${encodeURIComponent(id)}/reject`, {
    method: "POST",
    body: { reason },
  });
}

/** All rate-card rows — global defaults and country overrides, active and inactive. */
export async function getRateCards(): Promise<RateCardView[]> {
  return (await apiFetch<{ items: RateCardView[] }>("/admin/ads/rate-cards")).items;
}

/** Creates a rate row; null countryId writes the global default for that charge model. */
export function createRateCard(input: {
  countryId: string | null;
  chargeModel: ChargeModel;
  rateMinor: number;
  currencyCode: string;
}): Promise<RateCardView> {
  return apiFetch<RateCardView>("/admin/ads/rate-cards", { method: "POST", body: input });
}

/** Updates rate and/or active flag; the country+charge-model identity is immutable. */
export function updateRateCard(
  id: string,
  input: { rateMinor?: number; active?: boolean },
): Promise<RateCardView> {
  return apiFetch<RateCardView>(`/admin/ads/rate-cards/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: input,
  });
}

/** Deletes a rate row (global defaults can be re-added; deletion is audited). */
export function deleteRateCard(id: string): Promise<void> {
  return apiFetch<void>(`/admin/ads/rate-cards/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function getBoostPacks(): Promise<BoostPackView[]> {
  return (await apiFetch<{ items: BoostPackView[] }>("/admin/ads/boost-packs")).items;
}

/** Creates a pack, or replaces the one with this id. */
export function saveBoostPack(id: string | null, input: Omit<BoostPackView, "id">): Promise<BoostPackView> {
  return apiFetch<BoostPackView>(`/admin/ads/boost-packs${id ? `/${encodeURIComponent(id)}` : ""}`, {
    method: id ? "PUT" : "POST",
    body: input,
  });
}

export function deleteBoostPack(id: string): Promise<void> {
  return apiFetch<void>(`/admin/ads/boost-packs/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Whether feed ad slots that members' campaigns leave empty may show Google ads. */
export function getNetworkFill(): Promise<NetworkFillSetting> {
  return apiFetch<NetworkFillSetting>("/admin/ads/network-fill");
}

/** Turns Google ads in empty feed slots on or off for everyone (audited by the backend). */
export function setNetworkFill(enabled: boolean): Promise<NetworkFillSetting> {
  return apiFetch<NetworkFillSetting>("/admin/ads/network-fill", { method: "PUT", body: { enabled } });
}
