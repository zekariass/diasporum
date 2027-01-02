"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/business/action-form";
import { attempt, refreshDashboard, requireAccount } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { buildEventInput, parseEventDraft } from "@/lib/business/event-input";
import { accountPath, safeTimezone } from "@/lib/business/paths";
import { settingsInput, ticketInput } from "@/lib/business/tickets";

/*
 * Event and ticket changes. Everything in the arguments comes from the browser: ids are checked
 * before they reach a URL (lib/business/api.ts) and the backend checks the member's rights on every call.
 */

const BROKEN = { error: "Something is off with this page. Reload it and try again." };

/** Saves the form, and publishes the event if asked. Opens the event when it worked. */
export async function saveEvent(target: { account: string; eventId: string | null }, form: unknown, publish: boolean): Promise<ActionState> {
  const account = await requireAccount(target.account);
  const draft = parseEventDraft(form);
  if (!draft) return BROKEN;
  const { eventId } = target;
  const context = await attempt(async () => (eventId === null ? null : api.getEvent(eventId)));
  if (!context.ok) return { error: context.error };
  const stored = context.data;
  const built = buildEventInput(draft, stored, new Date());
  if (!built.ok) return { error: built.error };

  const open = (id: string, saved: string | null): never => {
    refreshDashboard();
    redirect(accountPath(account.id, "events", { event: id, saved }));
  };
  if (!stored) {
    const created = await attempt(() => api.createEvent({ ...built.input, businessAccountId: account.businessAccountId, draft: !publish }));
    if (!created.ok) return { error: created.error };
    return open(created.data.event.id, publish ? "published" : "yes");
  }
  const id = stored.event.id;
  const changed = Object.keys(built.input).length > 0;
  if (changed) {
    const saved = await attempt(() => api.updateEvent(id, built.input));
    if (!saved.ok) return { error: saved.error };
  }
  if (!publish) return open(id, changed ? "yes" : null);
  const published = await attempt(() => api.publishEvent(id));
  // The changes are saved either way.
  return open(id, published.ok ? "published" : "unpublished");
}

export async function publishEvent(eventId: string): Promise<ActionState> {
  const result = await attempt(() => api.publishEvent(eventId));
  refreshDashboard();
  return result.ok ? {} : { error: result.error };
}

export async function saveTicketSettings(eventId: string, form: unknown): Promise<ActionState> {
  const stored = await attempt(() => api.ticketSettings(eventId));
  if (!stored.ok) return { error: stored.error };
  const built = settingsInput(form, stored.data);
  if (!built.ok) return { error: built.error };
  const saved = await attempt(() => api.saveTicketSettings(eventId, built.input));
  if (!saved.ok) return { error: saved.error };
  refreshDashboard();
  return {};
}

/** Adds a ticket (`typeId` null) or changes one. */
export async function saveTicket(eventId: string, typeId: string | null, form: unknown): Promise<ActionState> {
  const context = await attempt(() => Promise.all([api.getEvent(eventId), api.ticketSettings(eventId), api.ticketTypes(eventId)]));
  if (!context.ok) return { error: context.error };
  const [{ event }, settings, types] = context.data;
  const stored = typeId === null ? null : types.find((t) => t.id === typeId);
  if (stored === undefined) return { error: "This ticket no longer exists. Reload the page." };
  if (!settings.currencyCode) return { error: "Turn on ticket sales first." };
  const built = ticketInput(form, {
    stored, currencyCode: stored?.currencyCode ?? settings.currencyCode, timezone: safeTimezone(event.timezone), startsAt: event.startsAt, now: new Date(),
  });
  if (!built.ok) return { error: built.error };
  const saved = await attempt(() => (stored ? api.updateTicketType(eventId, stored.id, built.input) : api.createTicketType(eventId, built.input)));
  if (!saved.ok) return { error: saved.error };
  refreshDashboard();
  return {};
}

export async function removeTicket(eventId: string, typeId: string): Promise<ActionState> {
  const removed = await attempt(() => api.removeTicketType(eventId, typeId));
  refreshDashboard();
  return removed.ok ? {} : { error: removed.error };
}
