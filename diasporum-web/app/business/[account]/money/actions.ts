"use server";

import type { ActionState } from "@/components/business/action-form";
import { attempt, refreshDashboard } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { isUuid } from "@/lib/business/paths";

/** Asks for everything an event can pay out now. `key` stays the same when it is sent again, so it can't be asked for twice. */
export async function askForPayout(eventId: string, payoutAccountId: string, key: string): Promise<ActionState> {
  if (!isUuid(key)) return { error: "Something is off with this page. Reload it and try again." };
  if (!isUuid(payoutAccountId)) return { error: "Choose where the money should go." };
  const done = await attempt(() => api.requestEventPayout({ eventId, payoutAccountId, idempotencyKey: key }));
  refreshDashboard();
  return done.ok ? {} : { error: done.error };
}
