/**
 * Organiser payout accounts — OrganiserPayoutController (/api/v1). Where
 * ticket money is sent (manual transfers by Diasporum). Sensitive values are
 * encrypted server-side and only ever returned masked; any edit resets
 * verification, so the app adds a new account instead of editing one.
 */

import type { ApiClient } from "@/core/api/api-client";
import type {
  PayoutAccount,
  PayoutAccountCommand,
  PayoutFieldRequirement,
} from "../types/ticket-types";

const AUTH = { authenticated: true } as const;

export function createPayoutAccountsApi(client: ApiClient) {
  return {
    /** Bank / mobile-money fields required in a country (OTHER is always allowed). */
    requirements: (countryId: string) =>
      client.get<{ items: PayoutFieldRequirement[] }>(
        `/api/v1/payout-account-requirements?countryId=${encodeURIComponent(countryId)}`,
        AUTH,
      ),

    /** The viewer's own accounts, or a business account's (finance role required). */
    list: (businessAccountId?: string | null) =>
      client.get<{ items: PayoutAccount[] }>(
        `/api/v1/me/payout-accounts${businessAccountId ? `?businessAccountId=${encodeURIComponent(businessAccountId)}` : ""}`,
        AUTH,
      ),

    create: (cmd: PayoutAccountCommand) =>
      client.post<PayoutAccount>("/api/v1/me/payout-accounts", cmd, AUTH),

    /** 409 PAYOUT_ACCOUNT_IN_USE once a payout was requested to it. */
    remove: (accountId: string) =>
      client.delete<void>(`/api/v1/me/payout-accounts/${accountId}`, AUTH),
  };
}

export type PayoutAccountsApi = ReturnType<typeof createPayoutAccountsApi>;
