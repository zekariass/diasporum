"use server";

import type { ActionState } from "@/components/business/action-form";
import { attempt, refreshDashboard, type Outcome } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { refundAmount } from "@/lib/business/returns";

/* Answers to returns and problems. The backend checks the ids, the member's role and what is still possible. */

/** Shows the return as it is now, also after an error: most errors mean that someone else answered it. */
function finish(result: Outcome<unknown>): ActionState {
  refreshDashboard();
  return result.ok ? {} : { error: result.error };
}

const text = (value: unknown, most: number) => (typeof value === "string" && value.trim().length <= most ? value.trim() : null);

export async function decide(shopId: string, returnId: string, approve: boolean, message: string): Promise<ActionState> {
  const words = text(message, 500);
  if (words === null) return { error: "Keep the message under 500 characters." };
  if (!approve && !words) return { error: "Write why in the message first. The buyer sees it." };
  return finish(await attempt(() => api.decideReturn(shopId, returnId, { approve: approve === true, decisionReason: words || null })));
}

/** The parcel is here: gives back everything, a part, or nothing when the buyer didn't ask for money. */
export async function receive(shopId: string, returnId: string, all: boolean, part: string): Promise<ActionState> {
  const stored = await attempt(() => api.getReturn(shopId, returnId));
  if (!stored.ok) return { error: stored.error };
  const { refundable } = stored.data;
  const amount = refundable && refundable.amountMinor > 0 ? refundAmount(all === true, String(part), refundable) : { amountMinor: 0 };
  if ("error" in amount) return amount;
  return finish(await attempt(() => api.receiveReturn(shopId, returnId, amount.amountMinor)));
}

export async function answerProblem(shopId: string, caseId: string, answer: string): Promise<ActionState> {
  const words = text(answer, 5000);
  if (!words) return { error: words === null ? "Keep the answer under 5,000 characters." : "Write your answer first." };
  return finish(await attempt(() => api.answerProblem(shopId, caseId, words)));
}
