"use client";

import { useState } from "react";
import { cancelEvent, decideRefunds, deleteEvent, refundTickets } from "@/app/business/[account]/events/actions";
import { money } from "@/lib/business/format";
import { canRefund, sum, ticketLook } from "@/lib/business/refunds";
import { ticketMoney } from "@/lib/business/tickets";
import type { TicketOrder } from "@/lib/business/types";
import { INPUT, Notice, PRIMARY, SECONDARY, Status } from "./ui";
import { useChange } from "./use-change";

/** Yes or no to what a buyer asked for. */
export function DecideRefund({ eventId, refundIds, amount }: { eventId: string; refundIds: string[]; amount: string }) {
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const { error, busy, run } = useChange();
  const answer = (approve: boolean) => run(() => decideRefunds(eventId, refundIds, approve, note));
  return (
    <div className="flex flex-col gap-3">
      {declining && (
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
          Why not (kept with the order)
          <textarea rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={`${INPUT} py-2.5`} />
        </label>
      )}
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        {declining ? (
          <>
            <button type="button" disabled={busy} onClick={() => answer(false)} className={PRIMARY}>{busy ? "Saving…" : "Decline the refund"}</button>
            <button type="button" disabled={busy} onClick={() => setDeclining(false)} className={SECONDARY}>Back</button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={() => answer(true)} className={PRIMARY}>{busy ? "Refunding…" : `Refund ${amount}`}</button>
            <button type="button" disabled={busy} onClick={() => setDeclining(true)} className={SECONDARY}>Decline</button>
          </>
        )}
      </div>
    </div>
  );
}

/** The tickets of one order; those that still can be are chosen to give back. */
export function RefundTickets({ eventId, order, mayRefund }: { eventId: string; order: TicketOrder; mayRefund: boolean }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const { error, busy, run } = useChange();
  // What was chosen may be refunded by now, here or by someone else.
  const picked = order.tickets.filter((t) => chosen.includes(t.id) && canRefund(t));
  const back = sum(picked.map((t) => t.amount));
  const amount = (n: number) => (n === 0 ? "Free" : money(ticketMoney(n, order.currencyCode)));
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y divide-line rounded-[10px] border border-line">
        {order.tickets.map((t, i) => {
          const open = mayRefund && canRefund(t);
          return (
            <li key={t.id}>
              <label className={`flex min-h-12 items-center gap-3 px-3.5 py-2 text-sm text-ink ${open ? "cursor-pointer" : ""}`}>
                {mayRefund && (
                  <input
                    type="checkbox"
                    aria-label={`Ticket ${i + 1}, ${t.ticketTypeName}`}
                    checked={picked.includes(t)}
                    disabled={!open || busy}
                    onChange={(e) => setChosen((all) => (e.target.checked ? [...all, t.id] : all.filter((id) => id !== t.id)))}
                    className="size-4 accent-brand-600 disabled:opacity-40"
                  />
                )}
                <span className="min-w-0 flex-1">{t.ticketTypeName}</span>
                <Status look={ticketLook(t)} />
                <span className="w-20 text-right tabular-nums">{amount(t.amount)}</span>
              </label>
            </li>
          );
        })}
      </ul>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      {picked.length > 0 && (
        <form
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => refundTickets(eventId, order.id, picked.map((t) => t.id), reason), () => {
              setChosen([]);
              setReason("");
            });
          }}
        >
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
            Why (kept with the order)
            <input required maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT} />
          </label>
          <p className="text-[13px] leading-[18px] text-muted">
            {back > 0 ? "The ticket stops working and the ticket price goes back to the buyer. The booking fee isn't returned. This can't be undone." : "The ticket stops working and the place is free again. This can't be undone."}
          </p>
          <button type="submit" disabled={busy} className={`self-start ${PRIMARY}`}>
            {busy ? "Saving…" : back > 0 ? `Refund ${amount(back)}` : picked.length === 1 ? "Cancel the ticket" : `Cancel ${picked.length} tickets`}
          </button>
        </form>
      )}
    </div>
  );
}

/** Cancels an event people know about, after a second look. */
export function CancelEvent({ eventId, paid }: { eventId: string; paid: boolean }) {
  const [sure, setSure] = useState(false);
  const [reason, setReason] = useState("");
  const { error, busy, run } = useChange();
  return (
    <div className="flex flex-col gap-3.5">
      <p className="text-sm leading-[22px] text-ink-soft">
        Everyone who is going hears about it straight away. {paid ? "Buyers get all their money back, with the booking fee. Tickets that were scanned already aren't refunded. " : ""}
        A cancelled event can&apos;t be brought back.
      </p>
      {sure && (
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
          Why it is cancelled (people who are going see this)
          <textarea rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} className={`${INPUT} py-2.5`} />
        </label>
      )}
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        {sure ? (
          <>
            <button type="button" disabled={busy} onClick={() => run(() => cancelEvent(eventId, reason))} className={`${SECONDARY} text-rose-700`}>
              {busy ? "Cancelling…" : "Yes, cancel the event"}
            </button>
            <button type="button" disabled={busy} onClick={() => setSure(false)} className={SECONDARY}>Keep the event</button>
          </>
        ) : (
          <button type="button" onClick={() => setSure(true)} className={`self-start ${SECONDARY}`}>Cancel event</button>
        )}
      </div>
    </div>
  );
}

export function DeleteEvent({ account, eventId }: { account: string; eventId: string }) {
  const [sure, setSure] = useState(false);
  const { error, busy, run } = useChange();
  return (
    <div className="flex flex-col gap-3.5">
      <p className="text-sm leading-[22px] text-ink-soft">Deleting removes it for good. That is only possible before it starts, while nobody is going and no ticket is sold.</p>
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        {sure ? (
          <>
            <button type="button" disabled={busy} onClick={() => run(() => deleteEvent(account, eventId))} className={`${SECONDARY} text-rose-700`}>{busy ? "Deleting…" : "Yes, delete it"}</button>
            <button type="button" disabled={busy} onClick={() => setSure(false)} className={SECONDARY}>Keep the event</button>
          </>
        ) : (
          <button type="button" onClick={() => setSure(true)} className={SECONDARY}>Delete event</button>
        )}
      </div>
    </div>
  );
}
