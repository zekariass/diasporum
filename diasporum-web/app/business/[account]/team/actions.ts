"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/business/action-form";
import { attempt, refreshDashboard, requireAccount, type Outcome } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { BUSINESS_PREFIX } from "@/lib/business/paths";
import { isTeamRole, parseUsername } from "@/lib/business/team";

/*
 * Changes to a business team. Everything in the arguments comes from the browser: ids are checked
 * before they reach a URL (lib/business/api.ts) and the backend checks the member's rank on every call.
 */

const BROKEN = { error: "Something is off with this page. Reload it and try again." };

async function change(accountId: string, call: (businessAccountId: string) => Promise<unknown>): Promise<ActionState> {
  const { businessAccountId } = await requireAccount(accountId);
  if (businessAccountId === null) return BROKEN;
  const result: Outcome<unknown> = await attempt(() => call(businessAccountId));
  refreshDashboard();
  return result.ok ? {} : { error: result.error };
}

export async function invite(accountId: string, typed: string, role: string): Promise<ActionState> {
  const username = parseUsername(typed);
  if (!username) return { error: "Type one username, such as @samuel." };
  if (!isTeamRole(role)) return BROKEN;
  return change(accountId, (id) => api.invite(id, { username, role }));
}

/** Gives a member another role. "OWNER" hands the business over: whoever does that becomes an administrator. */
export async function changeRole(accountId: string, userId: string, role: string): Promise<ActionState> {
  if (role === "OWNER") return change(accountId, (id) => api.makeOwner(id, userId));
  if (!isTeamRole(role)) return BROKEN;
  return change(accountId, (id) => api.changeRole(id, userId, role));
}

/** Takes someone off the team, or takes an invitation back (`invited`). */
export async function remove(accountId: string, userId: string, invited: boolean): Promise<ActionState> {
  return change(accountId, (id) => (invited ? api.withdrawInvitation(id, userId) : api.removeMember(id, userId)));
}

/** The signed-in person leaves the team, and goes on to what else they run. */
export async function leave(accountId: string): Promise<ActionState> {
  const result = await change(accountId, async (id) => {
    const me = await api.myId();
    if (me) await api.removeMember(id, me);
  });
  if (result.error) return result;
  redirect(BUSINESS_PREFIX);
}
