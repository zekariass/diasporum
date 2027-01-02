/** Who may do what to whom in a business team. Same ranks as the backend's BusinessAccountAuthorization, which checks every call. */

export const TEAM_ROLES = [
  { value: "ADMINISTRATOR", label: "Administrator" },
  { value: "EDITOR", label: "Editor" },
  { value: "LISTING_MANAGER", label: "Listing manager" },
  { value: "BILLING_MANAGER", label: "Billing manager" },
] as const;

const RANK: Record<string, number> = { OWNER: 40, ADMINISTRATOR: 30, EDITOR: 20, LISTING_MANAGER: 20, BILLING_MANAGER: 20 };
const rank = (role: string) => RANK[role] ?? 0;

/** The roles this member can give to others: only those below their own. */
export const rolesToGive = (mine: string) => TEAM_ROLES.filter((r) => rank(r.value) < rank(mine));

/** Whether this member can change or remove someone with that role. */
export const mayChange = (mine: string, theirs: string) => rank(theirs) < rank(mine);

export const isTeamRole = (role: unknown): role is string => TEAM_ROLES.some((r) => r.value === role);

/** "@samuel " → "samuel"; null when it can't be a username. */
export function parseUsername(typed: unknown): string | null {
  const name = typeof typed === "string" ? typed.trim().replace(/^@/, "") : "";
  return name && name.length <= 60 && !/\s/.test(name) ? name : null;
}

/** What each role can manage, for the table under the team. `true` is everything there, `false` nothing. */
export const ROLE_ACCESS: readonly { role: string; label: string; events: Access; shop: Access; messages: Access; ads: Access; directory: Access; team: Access }[] = [
  { role: "OWNER", label: "Owner", events: true, shop: "Everything", messages: true, ads: true, directory: true, team: true },
  { role: "ADMINISTRATOR", label: "Administrator", events: true, shop: "Everything", messages: true, ads: true, directory: true, team: true },
  { role: "EDITOR", label: "Editor", events: "Yes, not refunds or payouts", shop: "Edit products", messages: true, ads: true, directory: true, team: false },
  { role: "LISTING_MANAGER", label: "Listing manager", events: false, shop: "Products, stock, orders", messages: true, ads: true, directory: false, team: false },
  { role: "BILLING_MANAGER", label: "Billing manager", events: false, shop: "Payments only", messages: false, ads: false, directory: false, team: false },
];

export type Access = boolean | string;

export interface PlanLimit {
  featureKey: string;
  used: number;
  /** Null: no limit. */
  limit: number | null;
}

export const isFull = (l: PlanLimit) => l.limit !== null && l.used >= l.limit;

const SHOWN = [
  { featureKey: "BUSINESS_TEAM_SEATS", label: "Team members" },
  { featureKey: "BUSINESS_PROFILE_CREATE", label: "Directory profiles" },
  { featureKey: "BUSINESS_LOCATION_CREATE", label: "Locations" },
] as const;

/** The limits people run into here, in words: "2 of 3", "3 of 3 (full)", or just "4" without a limit. */
export function planUse(limits: readonly PlanLimit[]): (PlanLimit & { label: string; text: string })[] {
  return SHOWN.flatMap(({ featureKey, label }) => {
    const l = limits.find((x) => x.featureKey === featureKey);
    if (!l) return [];
    return [{ ...l, label, text: l.limit === null ? `${l.used}, no limit` : `${l.used} of ${l.limit}${isFull(l) ? " (full)" : ""}` }];
  });
}
