/**
 * Plain-language reasons the server gives for refusing an account deletion request.
 * A seller can't leave while buyers or money still depend on their shop; keys off
 * `ApiError.backendCode` and never shows the raw code.
 */
import { ApiError } from "@/core/api/api-error";

const MESSAGES: Record<string, string> = {
  ACCOUNT_DELETION_OPEN_SELLER_ORDERS:
    "Your shop still has orders in progress. Finish or cancel them, then try again.",
  ACCOUNT_DELETION_SELLER_BALANCE_OUTSTANDING:
    "Your shop still has money waiting to be paid to you. Once it has been paid out, you can delete your account.",
  ACCOUNT_DELETION_SELLER_PAYOUT_PENDING:
    "A payout to you is still on its way. Once it arrives, you can delete your account.",
  ACCOUNT_DELETION_OPEN_CASES:
    "Your shop has an open return, refund or dispute. Once it is resolved, you can delete your account.",
};

export function accountDeletionErrorMessage(cause: unknown, fallback: string): string {
  if (!ApiError.isApiError(cause)) return fallback;
  return (cause.backendCode && MESSAGES[cause.backendCode]) || cause.userMessage || fallback;
}
