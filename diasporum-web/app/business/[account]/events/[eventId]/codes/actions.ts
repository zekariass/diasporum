"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/business/action-form";
import { attempt, refreshDashboard, requireAccount } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { promoInput } from "@/lib/business/codes";
import { accountPath, safeTimezone } from "@/lib/business/paths";

/* Promo codes of an event. The backend checks the ids, the member's role and the rules of a code on every call. */

/** Makes a code (`codeId` null) or changes one, and opens it. */
export async function saveCode(target: { account: string; eventId: string; codeId: string | null }, form: unknown): Promise<ActionState> {
  const account = await requireAccount(target.account);
  const { eventId, codeId } = target;
  const context = await attempt(() => Promise.all([api.getEvent(eventId), api.ticketSettings(eventId), api.ticketTypes(eventId), api.promoCodes(eventId)]));
  if (!context.ok) return { error: context.error };
  const [{ event }, settings, types, codes] = context.data;
  const stored = codeId === null ? null : codes.find((c) => c.id === codeId);
  if (stored === undefined) return { error: "This code no longer exists." };
  if (!settings.currencyCode) return { error: "Turn on ticket sales first." };
  const built = promoInput(form, { stored, types, currencyCode: settings.currencyCode, timezone: safeTimezone(event.timezone), now: new Date() });
  if (!built.ok) return { error: built.error };
  const saved = await attempt(() => (stored ? api.replacePromoCode(eventId, stored.id, built.input) : api.createPromoCode(eventId, built.input)));
  if (!saved.ok) return { error: saved.error };
  refreshDashboard();
  redirect(accountPath(account.id, `events/${eventId}/codes`, { open: saved.data.id }));
}

export async function changeCode(eventId: string, codeId: string, change: "on" | "pause"): Promise<ActionState> {
  const done = await attempt(() => api.switchPromoCode(eventId, codeId, change === "on"));
  refreshDashboard();
  return done.ok ? {} : { error: done.error };
}

export async function deleteCode(eventId: string, codeId: string): Promise<ActionState> {
  const done = await attempt(() => api.deletePromoCode(eventId, codeId));
  refreshDashboard();
  if (!done.ok) return { error: done.error };
  return done.data.deleted ? {} : { error: "Someone has just used this code, so it is paused instead of deleted." };
}
