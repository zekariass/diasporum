"use client";

import { useActionState, useState } from "react";
import { rejectProof, verifyProof } from "@/app/admin-console/(dashboard)/billing/payment-proofs/actions";
import { formatDateTime, humanize } from "@/lib/ads/format";
import { checkSummary, formatMajor, PROOF_REJECTION_MAX, purposeLabel } from "@/lib/billing/proofs";
import type { PaymentProofView } from "@/lib/billing/types";
import type { FinanceState } from "@/lib/shop-finance/state";
import { Badge, Mono } from "./ui";
import { BTN_DANGER, BTN_GHOST, BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

/**
 * Manual transfer proofs, for Premium subscriptions and ad campaign funds alike.
 * `adsBase` is the console's ads path, resolved on the server (the slug is server-only).
 */
export function PaymentProofsQueue({
  proofs,
  reviewable,
  adsBase,
}: {
  proofs: PaymentProofView[];
  reviewable: boolean;
  adsBase: string;
}) {
  return (
    <ul className="space-y-4">
      {proofs.map((p) => (
        <li key={p.id}>
          <ProofCard proof={p} reviewable={reviewable} adsBase={adsBase} />
        </li>
      ))}
    </ul>
  );
}

function ProofCard({ proof: p, reviewable, adsBase }: { proof: PaymentProofView; reviewable: boolean; adsBase: string }) {
  const [mode, setMode] = useState<"verify" | "reject" | null>(null);
  const isAd = p.purpose === "AD_DEPOSIT";
  const check = checkSummary(p.checkStatus, p.checkDetail);

  return (
    <article className="space-y-4 rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-ink">{formatMajor(p.amount, p.currencyCode)}</p>
          <p className="text-sm text-ink-soft">
            {purposeLabel(p.purpose)} · Manual transfer
          </p>
          {isAd && p.purposeReferenceId ? (
            <p className="mt-0.5 text-sm">
              <a className="text-brand-700 hover:underline" href={`${adsBase}/${encodeURIComponent(p.purposeReferenceId)}`}>
                Open the campaign
              </a>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={isAd ? "info" : "neutral"}>{isAd ? "Ads" : "Premium"}</Badge>
          <Badge tone={p.status === "VERIFIED" ? "success" : p.status === "REJECTED" ? "danger" : "warning"}>
            {p.verifiedAutomatically ? "Verified automatically" : humanize(p.status)}
          </Badge>
        </div>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">Transfer reference</dt>
          <dd className="font-medium text-ink">{p.proofReference ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Receipt</dt>
          <dd className="text-ink">{p.mediaObjectId ? <Mono>{p.mediaObjectId}</Mono> : "None attached"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Paid into</dt>
          <dd className="text-ink">{p.bank ? bankLabel(p.bank) : "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Payer&apos;s account or phone</dt>
          <dd className="text-ink">{p.payerDetail ?? "—"}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs text-muted">Automatic check</dt>
          <dd className="mt-0.5">
            <Badge tone={check.tone}>{check.text}</Badge>
          </dd>
        </div>
        {p.notes ? (
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted">Member note</dt>
            <dd className="whitespace-pre-wrap text-ink">{p.notes}</dd>
          </div>
        ) : null}
        {p.rejectionReason ? (
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted">Rejection reason</dt>
            <dd className="text-ink">{p.rejectionReason}</dd>
          </div>
        ) : null}
      </dl>
      <p className="text-xs text-muted">
        Submitted {formatDateTime(p.createdAt)} · payment <Mono>{p.paymentId}</Mono>
      </p>

      {reviewable ? (
        <>
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <button
              type="button"
              className={mode === "verify" ? BTN_PRIMARY : BTN_GHOST}
              aria-expanded={mode === "verify"}
              onClick={() => setMode(mode === "verify" ? null : "verify")}
            >
              Verify transfer
            </button>
            <button
              type="button"
              className={mode === "reject" ? BTN_DANGER : BTN_GHOST}
              aria-expanded={mode === "reject"}
              onClick={() => setMode(mode === "reject" ? null : "reject")}
            >
              Reject proof
            </button>
          </div>
          {mode === "verify" && <VerifyForm proof={p} />}
          {mode === "reject" && <RejectForm proof={p} />}
        </>
      ) : null}
    </article>
  );
}

/** Checked banks come as keys (CBE_BIRR), others by the name an admin gave them. */
function bankLabel(bank: string): string {
  const names: Record<string, string> = {
    CBE: "Commercial Bank of Ethiopia",
    TELEBIRR: "telebirr",
    CBE_BIRR: "CBE Birr",
    DASHEN: "Dashen Bank",
    ABYSSINIA: "Bank of Abyssinia",
    MPESA: "M-Pesa",
  };
  return names[bank] ?? bank;
}

function VerifyForm({ proof: p }: { proof: PaymentProofView }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(verifyProof, {});
  const amount = formatMajor(p.amount, p.currencyCode);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm(`Confirm ${amount} arrived in the account? This settles the payment and cannot be undone.`)) {
          e.preventDefault();
        }
      }}
      className="space-y-3"
    >
      <input type="hidden" name="id" value={p.id} />
      <p className="text-sm text-ink-soft">
        Check the bank statement for a transfer of {amount} with this reference before verifying.
        {p.purpose === "AD_DEPOSIT" ? " The amount is added to the campaign budget and the campaign may go live." : ""}
      </p>
      <FormMessage state={state} />
      <button type="submit" disabled={pending || Boolean(state.done)} className={BTN_PRIMARY}>
        {pending ? "Saving…" : "Confirm verified"}
      </button>
    </form>
  );
}

function RejectForm({ proof: p }: { proof: PaymentProofView }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(rejectProof, {});
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="id" value={p.id} />
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Reason (shown to the member, at least 5 characters)</span>
        <textarea name="reason" rows={2} required minLength={5} maxLength={PROOF_REJECTION_MAX} className={`${FIELD} mt-1 block w-full resize-y`} />
      </label>
      <FormMessage state={state} />
      <button type="submit" disabled={pending || Boolean(state.done)} className={BTN_DANGER}>
        {pending ? "Saving…" : "Confirm rejection"}
      </button>
    </form>
  );
}
