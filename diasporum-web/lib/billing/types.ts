/** `PlanCatalogService` — `GET /admin/billing/plans`. */
export type FeatureKind = "SWITCH" | "QUOTA" | "LIMIT";

export interface PlanSetting {
  name: string;
  label: string;
  min: number;
  max: number;
  value: number;
}

export interface PlanFeature {
  featureKey: string;
  displayName: string;
  description: string | null;
  group: string;
  kind: FeatureKind;
  quotaScope: string | null;
  /** "No limit" would make no sense here, so a number must be given. */
  limitRequired: boolean;
  enabled: boolean;
  /** Null = no limit. */
  quantityLimit: number | null;
  resetPeriod: string | null;
  settings: PlanSetting[];
}

export interface PlanPrice {
  id: string;
  /** Null = every country without its own price. */
  countryId: string | null;
  countryName: string | null;
  currencyCode: string;
  /** Major units. */
  amount: number;
  billingInterval: string;
  intervalCount: number;
  billingArrangement: string;
  storeProductId: string | null;
}

export interface Plan {
  planKey: string;
  accountType: "PERSONAL" | "BUSINESS";
  displayName: string;
  description: string | null;
  free: boolean;
  onSale: boolean;
  subscribers: number;
  features: PlanFeature[];
  prices: PlanPrice[];
}

export interface BusinessPlan {
  businessAccountId: string;
  businessName: string;
  planKey: string;
  planName: string;
  /** Null = until changed. */
  endsAt: string | null;
}

export interface PriceInput {
  planKey: string;
  countryId: string | null;
  currencyCode: string;
  amount: string;
  billingInterval: string;
  intervalCount: number;
  billingArrangement: string;
  storeProductId: string | null;
}
