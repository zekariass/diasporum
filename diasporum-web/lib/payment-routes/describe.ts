/**
 * Plain-language descriptions of routes and corridors for the console: what activating or
 * deactivating one does to buyers and sellers, which warnings apply, and the list filters.
 * Pure functions (unit-tested). Imports only erased types and the console's format helpers.
 */
import { formatMinor, humanize } from "../ads/format.ts";
import type { CollectionRoute, Corridor, PayoutRoute, RouteKind } from "./types.ts";

/** Country id -> label such as "Kenya (KE)". */
export type CountryLabels = ReadonlyMap<string, string>;

export function countryLabel(labels: CountryLabels, id: string | null | undefined): string {
  if (!id) return "any country";
  return labels.get(id) ?? "an unknown country";
}

/** The slice of a provider account the route warnings need. */
export interface AccountInfo {
  id: string;
  status: string;
  /** null = undeclared (nothing is checked for it). */
  settlementCurrencies: string[] | null;
}

type AnyRoute = CollectionRoute | PayoutRoute;

export type RouteState = "live" | "inactive" | "scheduled" | "expired";

/** A route only takes payments when active AND inside its effective window. */
export function routeState(route: Pick<AnyRoute, "isActive" | "effectiveFrom" | "effectiveUntil">, now: Date): RouteState {
  if (!route.isActive) return "inactive";
  if (new Date(route.effectiveFrom).getTime() > now.getTime()) return "scheduled";
  if (route.effectiveUntil && new Date(route.effectiveUntil).getTime() <= now.getTime()) return "expired";
  return "live";
}

export function limitsText(route: Pick<AnyRoute, "currencyCode" | "minAmountMinor" | "maxAmountMinor">): string {
  const { currencyCode: cur, minAmountMinor: min, maxAmountMinor: max } = route;
  if (min === null && max === null) return "no amount limits";
  if (min !== null && max !== null) return `${formatMinor(min, cur)} to ${formatMinor(max, cur)}`;
  return min !== null ? `from ${formatMinor(min, cur)}` : `up to ${formatMinor(max, cur)}`;
}

const DESTINATIONS: Record<string, string> = {
  CONNECTED_ACCOUNT: "a connected provider account",
  BANK_ACCOUNT: "a bank account",
  MOBILE_MONEY: "mobile money",
};

export function destinationLabel(type: string): string {
  return DESTINATIONS[type] ?? humanize(type).toLowerCase();
}

function accountText(route: Pick<AnyRoute, "providerKey" | "accountLabel">): string {
  return `${humanize(route.providerKey)} account "${route.accountLabel}"`;
}

/** What switching a collection route on or off means for buyers, in one or two sentences. */
export function collectionImpact(route: CollectionRoute, countries: CountryLabels, activate: boolean): string {
  const market = countryLabel(countries, route.marketCountryId);
  const who = route.buyerCountryId
    ? `Buyers in ${countryLabel(countries, route.buyerCountryId)} shopping in the ${market} market`
    : `Buyers shopping in the ${market} market`;
  const method = humanize(route.paymentMethod).toLowerCase();
  if (activate) {
    return (
      `${who} paying in ${route.currencyCode} will be offered ${method} and charged through ${accountText(route)} ` +
      `(${limitsText(route)}). If several routes offer the same method, the lowest priority number (${route.priority} here) wins.`
    );
  }
  return (
    `${who} will no longer be offered ${method} in ${route.currencyCode} through ${accountText(route)}. ` +
    `If no other active route covers ${route.currencyCode} in this market, those buyers can't check out. Payments already made are not affected.`
  );
}

/** What switching a payout route on or off means for sellers. */
export function payoutImpact(route: PayoutRoute, countries: CountryLabels, activate: boolean): string {
  const payee = countryLabel(countries, route.payeeCountryId);
  const dest = destinationLabel(route.destinationType);
  if (activate) {
    return (
      `Sellers paid out in ${payee} will be paid in ${route.currencyCode} to ${dest} through ${accountText(route)} ` +
      `(${limitsText(route)}), lowest priority number first.`
    );
  }
  return (
    `Sellers paid out in ${payee} will no longer be paid in ${route.currencyCode} to ${dest} through ${accountText(route)}. ` +
    `If no other active route covers them, buyers can't check out items from these sellers.`
  );
}

export function routeImpact(kind: RouteKind, route: AnyRoute, countries: CountryLabels, activate: boolean): string {
  return kind === "collection"
    ? collectionImpact(route as CollectionRoute, countries, activate)
    : payoutImpact(route as PayoutRoute, countries, activate);
}

/**
 * Reasons an inactive route will be refused on activation, or why an active one may not take
 * payments, read from the route and its provider account. The database re-checks everything
 * (capabilities are only known to the backend), so this list is advice, not the authority.
 */
export function routeWarnings(kind: RouteKind, route: AnyRoute, account: AccountInfo | undefined, now: Date): string[] {
  const warnings: string[] = [];
  if (!account) {
    warnings.push("The provider account of this route could not be found.");
  } else {
    if (account.status !== "ACTIVE") {
      warnings.push(
        `The provider account is ${humanize(account.status).toLowerCase()}, so this route can't take payments until the account is active.`,
      );
    }
    if (kind === "collection" && account.settlementCurrencies && !account.settlementCurrencies.includes(route.currencyCode)) {
      warnings.push(
        `The provider account doesn't settle ${route.currencyCode} without currency conversion (it settles ${account.settlementCurrencies.join(", ")}). ` +
          `Add ${route.currencyCode} to the account's settlement currencies, or use another account.`,
      );
    }
  }
  const state = routeState(route, now);
  if (state === "scheduled") warnings.push("This route is active but its start date is still in the future.");
  if (state === "expired") warnings.push("This route is active but its end date has passed, so it takes no payments.");
  return warnings;
}

export type CorridorState = "live" | "approved" | "awaiting-approval" | "needs-fx";

/** Where a corridor is on its way to being live. A corridor needing FX can never go live. */
export function corridorState(c: Pick<Corridor, "isActive" | "complianceApprovedAt" | "transactionCurrency" | "settlementCurrency">): CorridorState {
  if (c.transactionCurrency !== c.settlementCurrency) return "needs-fx";
  if (c.isActive) return "live";
  return c.complianceApprovedAt ? "approved" : "awaiting-approval";
}

export function corridorWarnings(c: Corridor): string[] {
  const warnings: string[] = [];
  if (c.transactionCurrency !== c.settlementCurrency) {
    warnings.push(
      `This corridor settles ${c.settlementCurrency} for ${c.transactionCurrency} purchases, which would need currency conversion. ` +
        `Diasporum books no conversion, so it can't be activated. Create a corridor with the same currency instead.`,
    );
  }
  if (!c.complianceApprovedAt && !c.isActive) warnings.push("Not yet approved by compliance: record the approval reference before activating.");
  return warnings;
}

/** What switching a corridor on or off means for buyers. */
export function corridorImpact(c: Corridor, activate: boolean): string {
  if (activate) {
    return (
      `Buyers in ${c.marketIso2} will be able to buy from sellers paid out in ${c.payeeIso2}, paying in ${c.transactionCurrency}. ` +
      `The money stays in ${c.transactionCurrency} from collection to payout (no conversion).`
    );
  }
  return (
    `Buyers in ${c.marketIso2} will no longer be able to check out ${c.transactionCurrency} items from sellers paid out in ${c.payeeIso2}. ` +
    `Orders already paid are not affected.`
  );
}

// ---- list filters

export interface RouteFilters {
  /** Country id: the market or buyer country (collection) or the seller payout country (payout). */
  country?: string;
  currency?: string;
  /** Provider key, e.g. STRIPE. */
  provider?: string;
  /** Payment method (collection) or destination type (payout). */
  method?: string;
  status?: "active" | "inactive";
}

type Params = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  const trimmed = v?.trim();
  return trimmed ? trimmed : undefined;
}

/** Reads the page's search params into filters, dropping anything malformed. */
export function parseRouteFilters(params: Params): RouteFilters {
  const currency = one(params.currency)?.toUpperCase();
  const status = one(params.status);
  return {
    country: one(params.country),
    currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : undefined,
    provider: one(params.provider)?.toUpperCase(),
    method: one(params.method)?.toUpperCase(),
    status: status === "active" || status === "inactive" ? status : undefined,
  };
}

export function filterRoutes<T extends AnyRoute>(kind: RouteKind, routes: readonly T[], f: RouteFilters): T[] {
  return routes.filter((r) => {
    if (f.currency && r.currencyCode !== f.currency) return false;
    if (f.provider && r.providerKey.toUpperCase() !== f.provider) return false;
    if (f.status === "active" && !r.isActive) return false;
    if (f.status === "inactive" && r.isActive) return false;
    if (kind === "collection") {
      const c = r as CollectionRoute;
      if (f.country && c.marketCountryId !== f.country && c.buyerCountryId !== f.country) return false;
      if (f.method && c.paymentMethod !== f.method) return false;
    } else {
      const p = r as PayoutRoute;
      if (f.country && p.payeeCountryId !== f.country) return false;
      if (f.method && p.destinationType !== f.method) return false;
    }
    return true;
  });
}

export interface CorridorFilters {
  country?: string;
  currency?: string;
  status?: "active" | "inactive";
}

export function parseCorridorFilters(params: Params): CorridorFilters {
  const { country, currency, status } = parseRouteFilters(params);
  return { country, currency, status };
}

export function filterCorridors(corridors: readonly Corridor[], f: CorridorFilters): Corridor[] {
  return corridors.filter((c) => {
    if (f.country && c.marketCountryId !== f.country && c.payeeCountryId !== f.country) return false;
    if (f.currency && c.transactionCurrency !== f.currency) return false;
    if (f.status === "active" && !c.isActive) return false;
    if (f.status === "inactive" && c.isActive) return false;
    return true;
  });
}
