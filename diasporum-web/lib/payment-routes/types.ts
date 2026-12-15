/**
 * `PaymentsAdminController` route and corridor rows (`/admin/payments/collection-routes`,
 * `/payout-routes`, `/corridors`). The backend returns raw table rows with camel-cased keys.
 * Amounts are integer minor units of `currencyCode`; timestamps are ISO-8601.
 */

interface RouteBase {
  id: string;
  currencyCode: string;
  providerAccountId: string;
  /** Lower number = tried first. 0 to 10,000; default 100. */
  priority: number;
  minAmountMinor: number | null;
  maxAmountMinor: number | null;
  isActive: boolean;
  effectiveFrom: string;
  effectiveUntil: string | null;
  /** Why an admin switched it off (shown to other admins). */
  suspendedReason: string | null;
  createdAt: string;
  updatedAt: string;
  providerKey: string;
  accountLabel: string;
  /** Status of the provider account: only ACTIVE accounts can back an active route. */
  accountStatus: string;
}

/** How a buyer pays: market country (where the buyer shops), optional buyer country, method and account. */
export interface CollectionRoute extends RouteBase {
  marketCountryId: string;
  /** null = any buyer shopping in the market. */
  buyerCountryId: string | null;
  paymentMethod: string;
}

/** How a seller is paid out: seller payout country, destination type and account. */
export interface PayoutRoute extends RouteBase {
  payeeCountryId: string;
  destinationType: string;
}

/** Permission for buyers of one market to pay sellers paid out in another country. */
export interface Corridor {
  id: string;
  marketCountryId: string;
  payeeCountryId: string;
  marketIso2: string;
  payeeIso2: string;
  transactionCurrency: string;
  settlementCurrency: string;
  isActive: boolean;
  complianceApprovedAt: string | null;
  complianceReference: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export const ROUTE_KINDS = ["collection", "payout"] as const;
export type RouteKind = (typeof ROUTE_KINDS)[number];

export const DESTINATION_TYPES = ["CONNECTED_ACCOUNT", "BANK_ACCOUNT", "MOBILE_MONEY"] as const;

export interface CreateCollectionRouteBody {
  marketCountryId: string;
  buyerCountryId: string | null;
  currencyCode: string;
  paymentMethod: string;
  providerAccountId: string;
  priority: number;
  minAmountMinor: number | null;
  maxAmountMinor: number | null;
}

export interface CreatePayoutRouteBody {
  payeeCountryId: string;
  currencyCode: string;
  destinationType: string;
  providerAccountId: string;
  priority: number;
  minAmountMinor: number | null;
  maxAmountMinor: number | null;
}

export interface CreateCorridorBody {
  marketCountryId: string;
  payeeCountryId: string;
  transactionCurrency: string;
  settlementCurrency: string;
  notes: string | null;
}
