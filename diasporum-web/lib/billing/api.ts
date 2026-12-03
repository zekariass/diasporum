import "server-only";
import { apiFetch } from "@/lib/api/server";
import type { FeatureConfiguration, PersonalPlanKey } from "./types";

/** `BillingAdminController` — read side only for now. */
export function getExtendedFeatureConfigurations(planKey: PersonalPlanKey): Promise<FeatureConfiguration[]> {
  return apiFetch<FeatureConfiguration[]>("/admin/billing/extended-features", { query: { planKey } });
}
