/**
 * Reconciliation run summary / item helpers and the failures-view normaliser.
 * No imports: unit-tested directly by Node's test runner.
 */

export interface RunSummary {
  payments?: number;
  refunds?: number;
  transfers?: number;
  /** Balance-sweep payouts (item type PAYOUT). */
  balancePayouts?: number;
  matched?: number;
  exceptions?: number;
}

/** Runs store `summary` as JSON text; anything unreadable yields null rather than throwing. */
export function parseSummary(text: string | null | undefined): RunSummary | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
    const out: RunSummary = {};
    for (const key of ["payments", "refunds", "transfers", "balancePayouts", "matched", "exceptions"] as const) {
      const n = (value as Record<string, unknown>)[key];
      if (typeof n === "number") out[key] = n;
    }
    return out;
  } catch {
    return null;
  }
}

const SUMMARY_LABELS: [keyof RunSummary, string][] = [
  ["payments", "Payments"],
  ["refunds", "Refunds"],
  ["transfers", "Transfers"],
  ["balancePayouts", "Balance payouts"],
  ["matched", "Matched"],
  ["exceptions", "Exceptions"],
];

/** Label/value pairs for the keys present in a summary, in display order. */
export function summaryEntries(summary: RunSummary | null): { label: string; value: number }[] {
  if (!summary) return [];
  return SUMMARY_LABELS.flatMap(([key, label]) => (summary[key] === undefined ? [] : [{ label, value: summary[key] as number }]));
}

const ITEM_TYPE_LABELS: Record<string, string> = {
  PAYMENT: "Payment",
  REFUND: "Refund",
  TRANSFER: "Seller transfer",
  PAYOUT: "Balance payout",
};

export function itemTypeLabel(type: string): string {
  return ITEM_TYPE_LABELS[type] ?? type;
}

/**
 * Failures keys the backend may omit (older deployments lack `failedManualPayouts` and
 * `failedBalancePayouts`) become empty lists so the page never crashes on a missing key.
 */
export function withListDefaults<K extends string>(value: Partial<Record<K, unknown[]>>, keys: readonly K[]): Record<K, unknown[]> {
  const out = {} as Record<K, unknown[]>;
  for (const key of keys) out[key] = Array.isArray(value[key]) ? (value[key] as unknown[]) : [];
  return out;
}
