import "server-only";
import { apiFetch } from "@/lib/api/server";
import type {
  CollectionRoute,
  Corridor,
  CreateCollectionRouteBody,
  CreateCorridorBody,
  CreatePayoutRouteBody,
  PayoutRoute,
} from "./types";

/**
 * `PaymentsAdminController` (`/admin/payments/**`): collection routes, payout routes and
 * corridors. PLATFORM_ADMIN is enforced by the backend and every mutation is audited there.
 * Routes and corridors are created inactive; activation is a separate call that the database
 * guards (ROUTE_*, CK_CORRIDOR_*). There is no update endpoint: to change a route's priority
 * or limits, deactivate it and create a new one.
 */

const enc = encodeURIComponent;

export function getCollectionRoutes(): Promise<CollectionRoute[]> {
  return apiFetch<CollectionRoute[]>("/admin/payments/collection-routes");
}

export function createCollectionRoute(body: CreateCollectionRouteBody): Promise<CollectionRoute> {
  return apiFetch<CollectionRoute>("/admin/payments/collection-routes", { method: "POST", body });
}

export function setCollectionRouteActive(id: string, active: boolean, reason: string | null): Promise<CollectionRoute> {
  return apiFetch<CollectionRoute>(`/admin/payments/collection-routes/${enc(id)}/active`, {
    method: "POST",
    body: { active, reason },
  });
}

export function getPayoutRoutes(): Promise<PayoutRoute[]> {
  return apiFetch<PayoutRoute[]>("/admin/payments/payout-routes");
}

export function createPayoutRoute(body: CreatePayoutRouteBody): Promise<PayoutRoute> {
  return apiFetch<PayoutRoute>("/admin/payments/payout-routes", { method: "POST", body });
}

export function setPayoutRouteActive(id: string, active: boolean, reason: string | null): Promise<PayoutRoute> {
  return apiFetch<PayoutRoute>(`/admin/payments/payout-routes/${enc(id)}/active`, {
    method: "POST",
    body: { active, reason },
  });
}

export function getCorridors(): Promise<Corridor[]> {
  return apiFetch<Corridor[]>("/admin/payments/corridors");
}

export function createCorridor(body: CreateCorridorBody): Promise<Corridor> {
  return apiFetch<Corridor>("/admin/payments/corridors", { method: "POST", body });
}

export function approveCorridor(id: string, complianceReference: string): Promise<Corridor> {
  return apiFetch<Corridor>(`/admin/payments/corridors/${enc(id)}/approve`, {
    method: "POST",
    body: { complianceReference },
  });
}

/** Activation needs approval and no FX; the backend answers 409 with the rule's code otherwise. */
export function setCorridorActive(id: string, active: boolean): Promise<Corridor> {
  return apiFetch<Corridor>(`/admin/payments/corridors/${enc(id)}/active`, { method: "POST", body: { active } });
}
