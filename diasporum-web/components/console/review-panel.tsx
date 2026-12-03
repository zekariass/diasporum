"use client";

import { useActionState, useState } from "react";
import { reviewCampaign, type ReviewState } from "@/app/admin-console/(dashboard)/ads/actions";
import { REJECTION_REASON_MAX, REJECTION_REASON_MIN } from "@/lib/ads/types";

/** Approve / reject controls for a campaign in PENDING_REVIEW. */
export function ReviewPanel({ campaignId, campaignName }: { campaignId: string; campaignName: string }) {
  const [state, formAction, pending] = useActionState<ReviewState, FormData>(reviewCampaign, {});
  const [reason, setReason] = useState(state.reason ?? "");
  const length = reason.trim().length;
  const reasonValid = length >= REJECTION_REASON_MIN && length <= REJECTION_REASON_MAX;

  return (
    <div className="space-y-5">
      {state.error && (
        <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800 ring-1 ring-inset ring-rose-200">
          {state.error}
        </p>
      )}

      <form
        action={formAction}
        onSubmit={(e) => {
          if (!window.confirm(`Approve “${campaignName}”? It goes live as soon as it is funded.`)) e.preventDefault();
        }}
      >
        <input type="hidden" name="campaignId" value={campaignId} />
        <input type="hidden" name="decision" value="approve" />
        <button
          type="submit"
          disabled={pending}
          className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-wait disabled:opacity-60"
        >
          {pending ? "Working…" : "Approve campaign"}
        </button>
        <p className="mt-2 text-xs text-muted">
          Approves the campaign and its pending creatives. Funded campaigns go live; others wait for payment.
        </p>
      </form>

      <div className="relative text-center text-xs font-medium uppercase tracking-wider text-slate-400 before:absolute before:left-0 before:top-1/2 before:h-px before:w-full before:bg-line">
        <span className="relative bg-white px-2">or</span>
      </div>

      <form
        action={formAction}
        onSubmit={(e) => {
          if (!window.confirm(`Reject “${campaignName}”? The advertiser will see your reason.`)) e.preventDefault();
        }}
      >
        <input type="hidden" name="campaignId" value={campaignId} />
        <input type="hidden" name="decision" value="reject" />
        <label className="block">
          <span className="text-sm font-medium text-ink-soft">Rejection reason</span>
          <textarea
            name="reason"
            rows={4}
            required
            minLength={REJECTION_REASON_MIN}
            maxLength={REJECTION_REASON_MAX}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={Boolean(state.reasonError)}
            aria-describedby="reason-help"
            placeholder="What must the advertiser change? This is shown to them."
            className="mt-1.5 block w-full resize-y rounded-xl border border-line px-3.5 py-2.5 text-sm text-ink outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
          />
        </label>
        <p id="reason-help" className={`mt-1.5 flex justify-between text-xs ${state.reasonError ? "text-rose-700" : "text-muted"}`}>
          <span>{state.reasonError ?? `At least ${REJECTION_REASON_MIN} characters.`}</span>
          <span>
            {length}/{REJECTION_REASON_MAX}
          </span>
        </p>
        <button
          type="submit"
          disabled={pending || !reasonValid}
          className="mt-3 w-full rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Reject campaign
        </button>
      </form>
    </div>
  );
}
