"use server";

import { refresh } from "next/cache";
import { setCommunityActive, setModuleFlag, waiveCountryChangeWait } from "@/lib/community-access/api";
import { COMMUNITY_ACCESS_MESSAGES } from "@/lib/community-access/messages";
import { COMMUNITY_MODULES } from "@/lib/community-access/types";
import { guardedCall } from "@/lib/console/action";
import type { FinanceState } from "@/lib/shop-finance/state";

/*
 * Community-access admin actions. `/admin/community-access/**` requires PLATFORM_ADMIN on the
 * backend (the bearer is the caller's own session), which also audits every change.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "").trim();
}

const guarded = <T,>(call: () => Promise<T>) => guardedCall(COMMUNITY_ACCESS_MESSAGES, call);

/** Switches one module on or off at one scope: global, a country, or a community. */
export async function setModuleAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const moduleKey = text(formData, "moduleKey");
  const enabled = text(formData, "enabled");
  const countryId = text(formData, "countryId") || null;
  const communityId = text(formData, "communityId") || null;
  if (
    !(COMMUNITY_MODULES as readonly string[]).includes(moduleKey) ||
    (enabled !== "true" && enabled !== "false") ||
    (countryId !== null && !UUID_RE.test(countryId)) ||
    (communityId !== null && !UUID_RE.test(communityId)) ||
    (countryId !== null && communityId !== null)
  ) {
    return { error: "Invalid module request." };
  }

  const result = await guarded(() => setModuleFlag(moduleKey, { enabled: enabled === "true", countryId, communityId }));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: enabled === "true" ? "Switched on." : "Switched off." };
}

/** Activates or deactivates a community. */
export async function setCommunityActiveAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = text(formData, "communityId");
  const active = text(formData, "active");
  if (!UUID_RE.test(id) || (active !== "true" && active !== "false")) return { error: "Invalid community." };

  const result = await guarded(() => setCommunityActive(id, active === "true"));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: active === "true" ? "Community activated." : "Community deactivated." };
}

/** Support override: the member may change their countries again without waiting. */
export async function waiveCountryChangeAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const userId = text(formData, "userId");
  if (!UUID_RE.test(userId)) return { error: "Enter the member's user ID (a UUID)." };

  const result = await guarded(() => waiveCountryChangeWait(userId));
  if (!result.ok) return { error: result.error };
  const n = result.data.waived;
  return {
    done:
      n === 0
        ? "Nothing to waive: this member has no recent country change counting against them (or the ID is wrong)."
        : `Waived ${n} recent country ${n === 1 ? "change" : "changes"}. The member can change their countries again now.`,
  };
}
