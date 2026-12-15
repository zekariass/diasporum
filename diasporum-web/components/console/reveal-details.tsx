"use client";

import { useEffect, useState, useTransition } from "react";
import { revealDetails } from "@/app/admin-console/(dashboard)/payee-accounts/actions";
import type { ManualPayoutDetails } from "@/lib/shop-finance/types";
import { BTN_GHOST } from "./finance-ui";

/** Details disappear again after this long, so they never sit on an unattended screen. */
const AUTO_HIDE_MS = 60_000;

/**
 * "Reveal details" for a manual payout account. The clear bank / mobile-money details are
 * fetched ONLY on this click (the backend audits each view), held in component state only —
 * never in a cache, URL or log — and dropped on Hide, on auto-hide, or when the row unmounts.
 */
export function RevealDetails({ payoutAccountId }: { payoutAccountId: string }) {
  const [details, setDetails] = useState<ManualPayoutDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!details) return;
    const timer = window.setTimeout(() => setDetails(null), AUTO_HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [details]);

  function reveal() {
    setError(null);
    startTransition(async () => {
      const result = await revealDetails(payoutAccountId);
      if ("error" in result) {
        setDetails(null);
        setError(result.error);
      } else {
        setDetails(result.details);
      }
    });
  }

  if (!details) {
    return (
      <div className="space-y-1">
        <button type="button" onClick={reveal} disabled={pending} className={BTN_GHOST}>
          {pending ? "Loading…" : "Reveal details"}
        </button>
        <p className="text-xs text-muted">Each view is recorded in the audit log.</p>
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    );
  }

  const rows: { label: string; value: string | null }[] = [
    { label: "Account holder", value: details.accountHolderName },
    { label: "Bank", value: details.bankName },
    { label: "Account number / IBAN", value: details.accountNumber },
    { label: "Mobile-money number", value: details.mobileMoneyNumber },
    { label: "Country", value: details.destinationCountry },
    { label: "Currency", value: details.currencyCode },
  ];

  return (
    <div className="space-y-2 rounded-xl bg-amber-50 p-3 ring-1 ring-inset ring-amber-200">
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {rows
          .filter((r) => r.value)
          .map((r) => (
            <div key={r.label} className="min-w-0">
              <dt className="text-xs font-medium uppercase tracking-wide text-amber-900/70">{r.label}</dt>
              <dd className="break-all font-mono text-sm text-ink">{r.value}</dd>
            </div>
          ))}
      </dl>
      <button type="button" onClick={() => setDetails(null)} className={BTN_GHOST}>
        Hide details
      </button>
    </div>
  );
}
