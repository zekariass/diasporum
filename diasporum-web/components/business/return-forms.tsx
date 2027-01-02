"use client";

import { useState } from "react";
import { answerProblem, decide, receive } from "@/app/business/[account]/returns/actions";
import { money } from "@/lib/business/format";
import { refundAmount } from "@/lib/business/returns";
import type { Money } from "@/lib/business/types";
import { INPUT, Notice, PRIMARY, SECONDARY } from "./ui";
import { useChange } from "./use-change";

/** Approve or decline a return, with one message for either. */
export function AnswerReturn({ shopId, returnId, moneyBack }: { shopId: string; returnId: string; moneyBack: boolean }) {
  const [message, setMessage] = useState("");
  const { error, busy, run } = useChange();
  const answer = (approve: boolean) => run(() => decide(shopId, returnId, approve, message));
  return (
    <div className="flex flex-col gap-3.5 border-t border-line pt-5">
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
        Message to the buyer
        <textarea
          rows={3}
          maxLength={500}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="How to send it back, or why you can't accept it"
          className={`${INPUT} py-2.5 font-normal`}
        />
      </label>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => answer(true)} className={PRIMARY}>{busy ? "Saving…" : "Approve return"}</button>
        <button type="button" disabled={busy} onClick={() => answer(false)} className={SECONDARY}>Decline</button>
      </div>
      <p className="text-[13px] leading-[18px] text-muted">
        {moneyBack ? "No money goes back until you have the parcel." : "The buyer didn't ask for money. You agree on the new item once you have the parcel."}
      </p>
    </div>
  );
}

/** The parcel came back: how much to refund. `refundable` is null when the buyer didn't ask for money. */
export function ReceiveReturn({ shopId, returnId, refundable }: { shopId: string; returnId: string; refundable: Money | null }) {
  const [all, setAll] = useState(true);
  const [part, setPart] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const { error, busy, run } = useChange();
  const due = refundable && refundable.amountMinor > 0 ? refundable : null;
  const amount = due && refundAmount(all, part, due);
  const shown = due && amount && "amountMinor" in amount ? money({ ...due, amountMinor: amount.amountMinor }) : null;
  const save = () => {
    if (amount && "error" in amount) return setProblem(amount.error);
    setProblem(null);
    run(() => receive(shopId, returnId, all, part));
  };
  const words = problem ?? error;
  return (
    <div className="flex flex-col gap-3.5 border-t border-line pt-5">
      <h3 className="text-sm font-semibold text-ink">When the parcel arrives</h3>
      {due ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">How much to refund</legend>
          {[
            { value: true, label: `Refund all of it, ${money(due)}` },
            { value: false, label: "Refund part of it" },
          ].map((o) => (
            <label key={String(o.value)} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink">
              <input type="radio" name="refund" checked={all === o.value} onChange={() => setAll(o.value)} className="size-4 accent-brand-600" />
              {o.label}
            </label>
          ))}
          {!all && (
            <label className="flex w-56 max-w-full flex-col gap-1.5 text-sm font-medium text-ink-soft">
              Amount, in {due.currencyCode}
              <input value={part} onChange={(e) => setPart(e.target.value)} inputMode="decimal" autoComplete="off" className={INPUT} />
            </label>
          )}
        </fieldset>
      ) : (
        <p className="text-sm leading-[22px] text-ink-soft">
          {refundable
            ? "This order is refunded already, so no more money goes back."
            : "No money goes back. Send the new item yourself, and message the buyer to agree when."}
        </p>
      )}
      {words && <Notice tone="red" role="alert">{words}</Notice>}
      <button type="button" disabled={busy} onClick={save} className={`self-start ${PRIMARY}`}>
        {busy ? "Saving…" : shown ? `Parcel received, refund ${shown}` : "Parcel received"}
      </button>
      {due && <p className="text-[13px] leading-[18px] text-muted">Check the parcel first. A refund can&apos;t be undone.</p>}
    </div>
  );
}

/** The shop's one answer to a problem. */
export function AnswerProblem({ shopId, caseId }: { shopId: string; caseId: string }) {
  const [answer, setAnswer] = useState("");
  const { error, busy, run } = useChange();
  return (
    <form
      className="flex flex-col gap-3.5 border-t border-line pt-5"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => answerProblem(shopId, caseId, answer));
      }}
    >
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
        Your answer
        <textarea
          rows={5}
          maxLength={5000}
          required
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="What happened, and how you want to solve it"
          className={`${INPUT} py-2.5 font-normal`}
        />
      </label>
      <p className="text-[13px] leading-[18px] text-muted">
        You can answer once, so include everything, such as the tracking number. Diasporum reads both sides and decides.
      </p>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <button type="submit" disabled={busy} className={`self-start ${PRIMARY}`}>{busy ? "Sending…" : "Send answer"}</button>
    </form>
  );
}
