import "server-only";
import { apiFetch } from "@/lib/api/server";
import type { ModuleFlag } from "./types";

/**
 * `CommunityAccessAdminController` (`/admin/community-access/**`). PLATFORM_ADMIN is enforced
 * by the backend and every change is audited there.
 */

const BASE = "/admin/community-access";

/** Flags stored at exactly one scope: global (no ids), a country, or a community. */
export function getModuleFlags(scope: { countryId?: string | null; communityId?: string | null } = {}): Promise<ModuleFlag[]> {
  return apiFetch<ModuleFlag[]>(`${BASE}/modules`, {
    query: { countryId: scope.countryId ?? undefined, communityId: scope.communityId ?? undefined },
  });
}

/** Switches a module on or off at one scope (creates the flag when the scope had none). */
export function setModuleFlag(
  moduleKey: string,
  body: { enabled: boolean; countryId: string | null; communityId: string | null },
): Promise<ModuleFlag> {
  return apiFetch<ModuleFlag>(`${BASE}/modules/${encodeURIComponent(moduleKey)}`, { method: "PUT", body });
}

/** Activates or deactivates a community. */
export function setCommunityActive(communityId: string, active: boolean): Promise<void> {
  return apiFetch<void>(`${BASE}/communities/${encodeURIComponent(communityId)}`, { method: "PATCH", body: { active } });
}

/** Lets a member change their countries again without waiting; returns how many recorded moves stopped counting. */
export function waiveCountryChangeWait(userId: string): Promise<{ waived: number }> {
  return apiFetch<{ waived: number }>(`${BASE}/users/${encodeURIComponent(userId)}/country-change-waiver`, { method: "POST" });
}
