/**
 * Manual transfer: the member pays one of Diasporum's accounts and enters the reference from
 * the receipt. The backend looks the receipt up and decides; nothing here says it was paid.
 */
import type { TransferAccount, TransferView } from "../types/billing-types";

/** The longest reference the backend takes. */
export const PROOF_REFERENCE_MAX = 200;

/** What a bank needs besides the reference to find a receipt. */
export type PayerDetail = { kind: "account"; digits: number } | { kind: "phone" };

export function payerDetailFor(bank: string | null | undefined): PayerDetail | null {
  switch (bank) {
    case "CBE":
      return { kind: "account", digits: 8 };
    case "ABYSSINIA":
      return { kind: "account", digits: 5 };
    case "CBE_BIRR":
      return { kind: "phone" };
    default:
      return null;
  }
}

/** True when the typed digits are enough for the bank; empty is only fine for account digits. */
export function payerDetailValid(detail: PayerDetail | null, typed: string): boolean {
  if (!detail) return true;
  const digits = typed.replace(/\D/g, "").length;
  if (detail.kind === "phone") return digits >= 9;
  return digits === 0 || digits >= detail.digits;
}

export function accountKey(account: TransferAccount): string {
  return account.bank ?? account.bankName ?? account.accountNumber;
}

export type TransferStage = "form" | "paid" | "checking" | "notFound" | "mismatch" | "used";

/** Where a transfer stands, from what the server last said about it. */
export function transferStage(paymentStatus: string, proof: TransferView["proof"]): TransferStage {
  if (paymentStatus === "SUCCEEDED") return "paid";
  if (!proof || proof.status !== "PENDING") return "form";
  switch (proof.check) {
    case "NOT_FOUND":
      return "notFound";
    case "MISMATCH":
      return "mismatch";
    case "REFERENCE_USED":
      return "used";
    default:
      return "checking";
  }
}
