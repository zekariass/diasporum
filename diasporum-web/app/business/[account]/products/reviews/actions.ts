"use server";

import type { ActionState } from "@/components/business/action-form";
import { attempt, refreshDashboard } from "@/lib/business/access";
import * as api from "@/lib/business/api";

/** Posts or changes the shop's public reply to a review. The backend checks the ids and the member's role. */
export async function replyToShopReview(shopId: string, reviewId: string, _state: ActionState, form: FormData): Promise<ActionState> {
  const text = String(form.get("reply") ?? "").trim();
  if (!text) return { error: "Write a reply first." };
  if (text.length > 2000) return { error: "A reply can have up to 2,000 characters." };
  const result = await attempt(() => api.replyToShopReview(shopId, reviewId, text));
  if (!result.ok) return { error: result.error };
  refreshDashboard();
  return {};
}
