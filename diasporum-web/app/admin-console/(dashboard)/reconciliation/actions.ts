"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { consolePath } from "@/lib/console/config";
import { guarded, UUID_RE, type FinanceState } from "@/lib/shop-finance/action";
import { resolveReconciliationItem, runReconciliation } from "@/lib/shop-finance/api";
import { checkNote, RESOLUTION_NOTE_MIN, utcInstant } from "@/lib/shop-finance/validate";

/** Starts an internal-ledger reconciliation over a UTC window, then opens its run. */
export async function startRun(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const from = utcInstant(String(formData.get("from") ?? ""));
  const to = utcInstant(String(formData.get("to") ?? ""));
  if (!from || !to) return { error: "Enter both the start and the end of the window." };
  if (Date.parse(to) <= Date.parse(from)) return { error: "The end of the window must be after its start." };

  const result = await guarded(() => runReconciliation({ from, to }));
  if (!result.ok) return { error: result.error };
  redirect(`${consolePath("/reconciliation")}?run=${encodeURIComponent(result.data.runId)}`);
}

/** Marks a reconciliation exception as handled, with a note for the record. */
export async function resolveItem(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = String(formData.get("id") ?? "");
  if (!UUID_RE.test(id)) return { error: "Invalid item." };
  const note = checkNote(String(formData.get("note") ?? ""), RESOLUTION_NOTE_MIN, "resolution note");
  if (!note.ok) return { error: note.error };

  const result = await guarded(() => resolveReconciliationItem(id, note.value));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Resolved." };
}
