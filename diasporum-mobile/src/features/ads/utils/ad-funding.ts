/**
 * In-app ad funding ("Add funds"). The advertiser picks an amount and one of the billing
 * payment methods of their country (hosted checkout or bank transfer); the backend turns the
 * payment into a ledger deposit only after it confirms the payment itself (provider check or
 * an admin verifying the transfer proof). Nothing on the device decides that a deposit is paid.
 */

import { ApiError } from "@/core/api/api-error";
import { t } from "@/core/i18n";
import { friendlyBillingMessage } from "@/features/billing/utils/billing-errors";
import type {
  CampaignView,
  DepositCheckoutView,
  DepositPaymentState,
  DepositView,
  FundingView,
} from "../types/advertiser-types";
import { formatMinor, toMinor } from "./ad-money";
import { friendlyAdsMessage } from "./ads-errors";

/**
 * Where members can pay for ads and boosts in the app with a card, bank transfer or ArifPay.
 * Off by default: Apple requires in-app purchase for ads and boosts shown in the same app
 * (guideline 3.1.3(g)), and Google Play requires its own billing for digital services. Turn on
 * per platform with EXPO_PUBLIC_EXTERNAL_AD_FUNDING_PLATFORMS="android,ios". Where it is off,
 * free Premium boosts still work and the Diasporum team sends campaigns their payment details.
 */
export function adFundingPlatforms(
  raw: string | undefined = process.env.EXPO_PUBLIC_EXTERNAL_AD_FUNDING_PLATFORMS,
): string[] {
  return (raw ?? "")
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
}

export function inAppFundingEnabled(platform: string, allowed = adFundingPlatforms()): boolean {
  return allowed.includes(platform.toLowerCase());
}

/** Statuses the backend accepts deposits for (backend `AdFundingService.FUNDABLE`). */
const FUNDABLE_STATUSES = ["PENDING_PAYMENT", "ACTIVE", "PAUSED", "BUDGET_EXHAUSTED"];

/** Campaigns worth offering in the "Add funds" picker; the backend has the final say. */
export function fundableCampaigns(campaigns: CampaignView[]): CampaignView[] {
  return campaigns.filter((c) => FUNDABLE_STATUSES.includes(c.status));
}

export function fundingReasonMessage(reason: string | null | undefined): string {
  switch (reason) {
    case "AD_SCHEDULE_ENDED":
      return t("adFunds.reasonEnded");
    case "AD_CAMPAIGN_FULLY_FUNDED":
      return t("adFunds.reasonFullyFunded");
    case "AD_CURRENCY_NOT_PAYABLE":
      return t("adFunds.reasonCurrency");
    case "AD_NO_PAYMENT_METHOD":
      return t("adFunds.reasonNoMethod");
    default:
      return t("adFunds.reasonNotFundable");
  }
}

/** Friendly copy for a funding failure; never the raw backend code. */
export function friendlyFundingMessage(error: unknown, fallback: string): string {
  const code = ApiError.isApiError(error) ? error.backendCode : null;
  switch (code) {
    case "AD_CAMPAIGN_NOT_FUNDABLE":
    case "AD_SCHEDULE_ENDED":
    case "AD_CAMPAIGN_FULLY_FUNDED":
    case "AD_CURRENCY_NOT_PAYABLE":
    case "AD_NO_PAYMENT_METHOD":
      return fundingReasonMessage(code);
    case "AD_DEPOSIT_AMOUNT_INVALID":
    case "BILLING_AMOUNT_INVALID":
      return t("adFunds.errorAmount");
    case "PAYMENT_PROVIDER_ONE_TIME_UNSUPPORTED":
    case "PAYMENT_PROVIDER_NOT_AVAILABLE":
    case "PAYMENT_METHOD_NOT_SUPPORTED":
      return t("adFunds.errorMethod");
    case "IDEMPOTENCY_KEY_REUSED":
      return t("adFunds.errorIdempotency");
    default: {
      const billing = friendlyBillingMessage(error, "");
      return billing || friendlyAdsMessage(error, fallback);
    }
  }
}

export type AmountCheck = { amountMinor: number; error: null } | { amountMinor: null; error: string };

/** Parses the typed major-unit amount against the backend's allowed range for the campaign. */
export function checkAmount(text: string, funding: FundingView): AmountCheck {
  const range = () =>
    t("adFunds.amountInvalid", {
      min: formatMinor(funding.minAmountMinor, funding.currencyCode),
      max: formatMinor(funding.maxAmountMinor, funding.currencyCode),
    });
  const minor = toMinor(text, funding.currencyCode);
  if (minor === null || minor < funding.minAmountMinor || minor > funding.maxAmountMinor) {
    return { amountMinor: null, error: range() };
  }
  return { amountMinor: minor, error: null };
}

/** A FLAT fee is paid in full; the backend says so with min == max. */
export function isFixedAmount(funding: FundingView): boolean {
  return funding.minAmountMinor === funding.maxAmountMinor;
}

/** The hosted page to open for a deposit checkout, when the provider asked for one. */
export function depositCheckoutUrl(checkout: DepositCheckoutView): string | null {
  if (checkout.status !== "REQUIRES_ACTION") return null;
  const url = checkout.details?.paymentUrl;
  return typeof url === "string" && url.startsWith("https://") ? url : null;
}

/** Where the app goes after a deposit was started. */
export type DepositNextStep =
  | { kind: "hosted"; url: string; returnUrlPrefix: string }
  | { kind: "transfer" }
  | { kind: "done" };

export function depositNextStep(checkout: DepositCheckoutView): DepositNextStep {
  if (checkout.status === "SUCCEEDED") return { kind: "done" };
  const url = depositCheckoutUrl(checkout);
  if (url) {
    const prefix = checkout.details?.returnUrlPrefix;
    return { kind: "hosted", url, returnUrlPrefix: typeof prefix === "string" ? prefix : "" };
  }
  return { kind: "transfer" };
}

export function depositStatusLabel(status: string): string {
  switch (status) {
    case "PAID":
      return t("adFunds.statusPaid");
    case "AWAITING_VERIFICATION":
      return t("adFunds.statusAwaitingVerification");
    case "PROOF_REJECTED":
      return t("adFunds.statusProofRejected");
    case "FAILED":
      return t("adFunds.statusFailed");
    default:
      return t("adFunds.statusAwaitingPayment");
  }
}

/** What the advertiser can still do about a deposit from the billing screen. */
export function depositAction(deposit: DepositView): "proof" | "confirm" | null {
  if (deposit.status === "PROOF_REJECTED") return "proof";
  if (deposit.status !== "AWAITING_PAYMENT") return null;
  return deposit.requiresManualVerification ? "proof" : "confirm";
}

/** Deposits that still need the advertiser or the team, newest first. */
export function openDeposits(deposits: DepositView[]): DepositView[] {
  return deposits
    .filter((d) => d.status !== "PAID" && d.status !== "FAILED")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Asks the backend to confirm until the payment is final or the attempts run out; hosted
 * providers can take a few seconds to mark a session paid after redirecting.
 */
export async function pollDepositPayment(
  confirm: () => Promise<DepositPaymentState>,
  opts: { attempts?: number; delayMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<DepositPaymentState> {
  const attempts = opts.attempts ?? 5;
  const delayMs = opts.delayMs ?? 2000;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let state = await confirm();
  for (let i = 1; i < attempts && state.status === "PENDING"; i++) {
    await sleep(delayMs);
    state = await confirm();
  }
  return state;
}
