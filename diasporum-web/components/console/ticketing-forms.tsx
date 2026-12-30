"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import {
  completeManualRefundAction,
  deactivateFeeRuleAction,
  loadEventCategories,
  overrideRefundAction,
  payoutAction,
  publishFeeRuleAction,
  revealPayoutAccount,
  verifyPayoutAccountAction,
} from "@/app/admin-console/(dashboard)/ticketing/actions";
import type { FinanceState } from "@/lib/shop-finance/state";
import { FEE_MODEL_LABELS, type PayoutAction } from "@/lib/ticketing/describe";
import type { EventCategory } from "@/lib/ticketing/types";
import { FEE_MODEL_VALUES, PAYOUT_DELAY_MAX_DAYS, REASON_MAX, REFERENCE_MAX } from "@/lib/ticketing/validate";
import { BTN_DANGER, BTN_GHOST, BTN_PRIMARY, FIELD, FormMessage } from "./finance-ui";

export interface Option {
  value: string;
  label: string;
}

/* ---------------------------------------------------------------- payouts */

const ACTION_META: Record<PayoutAction, { label: string; confirm?: string; danger?: boolean; needs?: "reference" | "reason" }> = {
  approve: {
    label: "Approve",
    confirm: "Approve this payout? It moves to processing: you then transfer the money and record the reference.",
  },
  hold: { label: "Put on hold" },
  release: { label: "Release hold" },
  reject: { label: "Cancel payout", danger: true, needs: "reason" },
  complete: { label: "Record transfer", needs: "reference" },
  fail: { label: "Mark failed", danger: true, needs: "reason" },
};

/**
 * The actions a payout allows in its status. Approve, hold and release are one click (approve
 * asks first); cancel and fail ask for a reason the organiser sees; recording the transfer asks
 * for its reference and a confirmation, because it debits the organiser's balance.
 */
export function PayoutActions({ id, actions, amount }: { id: string; actions: PayoutAction[]; amount: string }) {
  const [open, setOpen] = useState<PayoutAction | null>(null);
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(payoutAction, {});
  if (actions.length === 0) return null;

  const simple = actions.filter((a) => !ACTION_META[a].needs);
  const detailed = actions.filter((a) => ACTION_META[a].needs);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {simple.map((a) => (
          <form
            key={a}
            action={formAction}
            onSubmit={(e) => {
              const question = ACTION_META[a].confirm;
              if (question && !window.confirm(question)) e.preventDefault();
            }}
          >
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="action" value={a} />
            <button type="submit" disabled={pending} className={a === "approve" ? BTN_PRIMARY : BTN_GHOST}>
              {ACTION_META[a].label}
            </button>
          </form>
        ))}
        {detailed.map((a) => (
          <button
            key={a}
            type="button"
            aria-expanded={open === a}
            onClick={() => setOpen(open === a ? null : a)}
            className={open === a ? (ACTION_META[a].danger ? BTN_DANGER : BTN_PRIMARY) : BTN_GHOST}
          >
            {ACTION_META[a].label}
          </button>
        ))}
      </div>

      {open && (
        <form
          action={formAction}
          onSubmit={(e) => {
            const question =
              open === "complete"
                ? `Confirm you transferred ${amount} to the organiser? This debits the event's balance.`
                : open === "fail"
                  ? "Mark this payout as failed? The organiser is told the reason."
                  : "Cancel this payout? The organiser is told the reason.";
            if (!window.confirm(question)) e.preventDefault();
          }}
          className="space-y-3 rounded-xl border border-line bg-slate-50 p-4"
        >
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value={open} />
          {ACTION_META[open].needs === "reference" ? (
            <label className="block">
              <span className="text-xs font-medium text-ink-soft">Transfer reference (bank or mobile-money transaction ID)</span>
              <input name="reference" required maxLength={REFERENCE_MAX} className={`${FIELD} mt-1 block w-full`} />
            </label>
          ) : (
            <label className="block">
              <span className="text-xs font-medium text-ink-soft">Reason (shown to the organiser)</span>
              <textarea name="reason" rows={2} required minLength={3} maxLength={REASON_MAX} className={`${FIELD} mt-1 block w-full resize-y`} />
            </label>
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={pending} className={ACTION_META[open].danger ? BTN_DANGER : BTN_PRIMARY}>
              {pending ? "Saving…" : `Confirm: ${ACTION_META[open].label.toLowerCase()}`}
            </button>
            <button type="button" className={BTN_GHOST} onClick={() => setOpen(null)}>
              Close
            </button>
          </div>
        </form>
      )}
      <FormMessage state={state} />
    </div>
  );
}

/* ---------------------------------------------------------- payout accounts */

/** Details disappear again after this long, so they never sit on an unattended screen. */
const AUTO_HIDE_MS = 60_000;

/**
 * "Reveal details" for an organiser payout account. The clear details are fetched ONLY on this
 * click, held in component state only (never a cache, URL or log), and dropped on Hide, on
 * auto-hide or when the row unmounts.
 */
export function RevealPayoutAccount({ accountId }: { accountId: string }) {
  const [rows, setRows] = useState<{ label: string; value: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!rows) return;
    const timer = window.setTimeout(() => setRows(null), AUTO_HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [rows]);

  function reveal() {
    setError(null);
    startTransition(async () => {
      const result = await revealPayoutAccount(accountId);
      if ("error" in result) {
        setRows(null);
        setError(result.error);
      } else {
        setRows(result.rows);
      }
    });
  }

  if (!rows) {
    return (
      <div className="space-y-1">
        <button type="button" onClick={reveal} disabled={pending} className={BTN_GHOST}>
          {pending ? "Loading…" : "Reveal details"}
        </button>
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl bg-amber-50 p-3 ring-1 ring-inset ring-amber-200">
      {rows.length === 0 ? (
        <p className="text-sm text-ink-soft">No details are stored for this account.</p>
      ) : (
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {rows.map((r) => (
            <div key={r.label} className="min-w-0">
              <dt className="text-xs font-medium uppercase tracking-wide text-amber-900/70">{r.label}</dt>
              <dd className="break-all font-mono text-sm text-ink">{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <button type="button" onClick={() => setRows(null)} className={BTN_GHOST}>
        Hide details
      </button>
    </div>
  );
}

/** Verify or reject an organiser payout account. Rejection notes are required and shown to the organiser. */
export function PayoutAccountReview({ id, current }: { id: string; current: string }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(verifyPayoutAccountAction, {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
        const question =
          decision === "verify"
            ? "Verify this account? Approved payouts will be transferred to its details."
            : "Reject this account? Payouts to it can't be approved until the organiser fixes it.";
        if (!window.confirm(question)) e.preventDefault();
      }}
      className="space-y-3"
    >
      <input type="hidden" name="id" value={id} />
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Notes (how the details were checked; required to reject)</span>
        <input name="notes" maxLength={REASON_MAX} className={`${FIELD} mt-1 block w-full`} />
      </label>
      <div className="flex flex-wrap gap-2">
        {current !== "VERIFIED" && (
          <button type="submit" name="decision" value="verify" disabled={pending} className={BTN_PRIMARY}>
            {pending ? "Saving…" : "Verify"}
          </button>
        )}
        {current !== "REJECTED" && (
          <button type="submit" name="decision" value="reject" disabled={pending} className={BTN_DANGER}>
            {pending ? "Saving…" : "Reject"}
          </button>
        )}
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/* ---------------------------------------------------------------- refunds */

/** Records the transfer that paid a buyer back by hand. */
export function ManualRefundForm({ id, amount, buyer }: { id: string; amount: string; buyer: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(completeManualRefundAction, {});
  if (!open) {
    return (
      <button type="button" className={BTN_GHOST} aria-expanded={false} onClick={() => setOpen(true)}>
        Record refund paid
      </button>
    );
  }
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm(`Confirm you paid ${amount} back to ${buyer}? The tickets are voided.`)) e.preventDefault();
      }}
      className="space-y-3 rounded-xl border border-line bg-slate-50 p-4"
    >
      <input type="hidden" name="id" value={id} />
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Transfer reference</span>
        <input name="reference" required maxLength={REFERENCE_MAX} className={`${FIELD} mt-1 block w-full`} />
      </label>
      <FormMessage state={state} />
      <div className="flex gap-2">
        <button type="submit" disabled={pending || Boolean(state.done)} className={BTN_PRIMARY}>
          {pending ? "Saving…" : "Confirm refund paid"}
        </button>
        <button type="button" className={BTN_GHOST} onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
    </form>
  );
}

/** Admin-override refund: every refundable ticket of an order, or only the listed ones. */
export function OverrideRefundForm() {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(overrideRefundAction, {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm("Refund these tickets? They are voided, the buyer is paid back and the organiser's balance is reduced. This can't be undone.")) {
          e.preventDefault();
        }
      }}
      className="space-y-3"
    >
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Order ID</span>
        <input name="orderId" required pattern="[0-9a-fA-F-]{36}" placeholder="00000000-0000-0000-0000-000000000000" className={`${FIELD} mt-1 block w-full font-mono`} />
      </label>
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Ticket IDs (optional; blank refunds every refundable ticket, checked-in ones included)</span>
        <textarea name="ticketIds" rows={2} className={`${FIELD} mt-1 block w-full resize-y font-mono`} />
      </label>
      <label className="block">
        <span className="text-xs font-medium text-ink-soft">Reason (recorded and shown to the buyer)</span>
        <textarea name="reason" rows={2} required minLength={3} maxLength={REASON_MAX} className={`${FIELD} mt-1 block w-full resize-y`} />
      </label>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} className={BTN_DANGER}>
        {pending ? "Refunding…" : "Refund tickets"}
      </button>
    </form>
  );
}

/* --------------------------------------------------------------- fee rules */

/**
 * Publish a fee rule for a scope (global or a country, all categories or one). Publishing
 * replaces the scope's active rule. The category list follows the chosen country: global
 * categories plus that country's own.
 */
export function FeeRuleForm({ countries, globalCategories }: { countries: Option[]; globalCategories: EventCategory[] }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(publishFeeRuleAction, {});
  const [countryId, setCountryId] = useState("");
  const [categories, setCategories] = useState<EventCategory[]>(globalCategories);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [loading, startTransition] = useTransition();
  const [feeModel, setFeeModel] = useState<string>("BUYER_PAYS");

  function chooseCountry(next: string) {
    setCountryId(next);
    setCategoryError(null);
    if (next === "") {
      setCategories(globalCategories);
      return;
    }
    startTransition(async () => {
      const result = await loadEventCategories(next);
      if ("error" in result) {
        setCategories(globalCategories);
        setCategoryError(result.error);
      } else {
        setCategories(result.items);
      }
    });
  }

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm("Publish this fee rule? It replaces the active rule of the same scope for new ticket orders.")) {
          e.preventDefault();
        }
      }}
      className="space-y-4"
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Market</span>
          <select name="countryId" value={countryId} onChange={(e) => chooseCountry(e.target.value)} className={`${FIELD} mt-1 block w-56`}>
            <option value="">Global (every market)</option>
            {countries.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Event category</span>
          <select name="eventCategoryId" disabled={loading} className={`${FIELD} mt-1 block w-56`} key={countryId}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName}
                {c.countryId ? "" : " (global)"}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Currency</span>
          <input name="currencyCode" required maxLength={3} placeholder="GBP" className={`${FIELD} mt-1 block w-24 uppercase`} />
        </label>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Commission (%)</span>
          <input name="commissionPercent" required inputMode="decimal" placeholder="5" className={`${FIELD} mt-1 block w-28`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Fixed fee per ticket</span>
          <input name="fixedFee" inputMode="decimal" placeholder="0.30" className={`${FIELD} mt-1 block w-28`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Who pays the fee</span>
          <select name="feeModel" value={feeModel} onChange={(e) => setFeeModel(e.target.value)} className={`${FIELD} mt-1 block w-64`}>
            {FEE_MODEL_VALUES.map((m) => (
              <option key={m} value={m}>
                {FEE_MODEL_LABELS[m]}
              </option>
            ))}
          </select>
        </label>
        {feeModel === "SPLIT" && (
          <label className="block">
            <span className="text-xs font-medium text-ink-soft">Organiser&apos;s share (%)</span>
            <input name="organiserSplitPercent" required inputMode="decimal" placeholder="50" className={`${FIELD} mt-1 block w-28`} />
          </label>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Minimum payout (optional)</span>
          <input name="minPayoutAmount" inputMode="decimal" placeholder="20.00" className={`${FIELD} mt-1 block w-32`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">Payout delay (days after the event ends)</span>
          <input
            name="payoutDelayDays"
            required
            type="number"
            min={0}
            max={PAYOUT_DELAY_MAX_DAYS}
            defaultValue={7}
            className={`${FIELD} mt-1 block w-28`}
          />
        </label>
      </div>

      {categoryError && (
        <p role="alert" className="text-sm font-medium text-rose-700">
          Couldn&apos;t load this country&apos;s categories: {categoryError}
        </p>
      )}
      <p className="text-xs text-muted">
        The commission is a percentage of each ticket&apos;s price after discounts. The fixed fee is in the rule&apos;s currency and
        only applies to events priced in that currency. Free tickets never pay a fee.
      </p>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} className={BTN_PRIMARY}>
        {pending ? "Publishing…" : "Publish rule"}
      </button>
    </form>
  );
}

/** Deactivates an active fee rule after spelling out what the scope falls back to. */
export function DeactivateFeeRule({ id, impact }: { id: string; impact: string }) {
  const [state, formAction, pending] = useActionState<FinanceState, FormData>(deactivateFeeRuleAction, {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm(`Deactivate this fee rule? ${impact}`)) e.preventDefault();
      }}
      className="space-y-2"
    >
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending || Boolean(state.done)} className={BTN_GHOST}>
        {pending ? "Saving…" : "Deactivate"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
