/** `BillingAdminService.FeatureConfigurationView` — `GET /admin/billing/extended-features?planKey=`. */
export interface FeatureConfiguration {
  featureKey: string;
  displayName: string;
  /** e.g. PER_COMMUNITY / PER_USER — the unit a quota is counted against. */
  quotaScope: string;
  featureActive: boolean;
  /** Whether the plan grants the feature. */
  enabled: boolean;
  /** Null = unlimited (when enabled). */
  quantityLimit: number | null;
  resetPeriod: string | null;
}

/** Personal plans seeded by V1 (`billing_plans`); extended-community features are personal. */
export const PERSONAL_PLANS = [
  { key: "FREE", label: "Free" },
  { key: "SILVER", label: "Silver" },
  { key: "GOLD", label: "Gold" },
] as const;

export type PersonalPlanKey = (typeof PERSONAL_PLANS)[number]["key"];
