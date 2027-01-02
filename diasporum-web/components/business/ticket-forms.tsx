"use client";

import { useState, useTransition } from "react";
import { removeTicket, saveTicket, saveTicketSettings } from "@/app/business/[account]/events/actions";
import type { ActionState } from "./action-form";
import type { StatusLook } from "@/lib/business/labels";
import { FEE_MODELS, REFUND_POLICIES, type SettingsDraft, type TicketDraft } from "@/lib/business/tickets";
import { Card, Choices, DATE, Empty, Field, INPUT, Notice, PRIMARY, SECONDARY, SELECT, Status, Tick } from "./ui";

/** Runs one change at a time; what was typed stays when it doesn't work. */
function useChange() {
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const run = (change: () => Promise<ActionState>, done?: () => void) => {
    setError(null);
    start(async () => {
      const result = await change();
      start(() => {
        if (result.error) setError(result.error);
        else done?.();
      });
    });
  };
  return { error, busy, run };
}

/** Whether tickets are sold, in which currency, who pays the booking fee and the refund rule. */
export function TicketSettingsForm({ eventId, start, currencies, currencyFixed, refundsFixed }: {
  eventId: string;
  start: SettingsDraft;
  currencies: string[];
  currencyFixed: boolean;
  /** Why the refund rule can't change; null when it can. */
  refundsFixed: string | null;
}) {
  const [draft, setDraft] = useState(start);
  const [saved, setSaved] = useState(false);
  const { error, busy, run } = useChange();
  const set = (change: Partial<SettingsDraft>) => {
    setDraft((d) => ({ ...d, ...change }));
    setSaved(false);
  };
  return (
    <Card title="Ticket sales">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveTicketSettings(eventId, draft), () => setSaved(true));
        }}
      >
        <Tick
          label="Sell tickets for this event"
          detail="People book a ticket in the app, paid or free. Without tickets they just say they're going."
          checked={draft.selling}
          onChange={(selling) => set({ selling })}
        />
        {draft.selling && (
          <>
            <div className="sm:max-w-xs">
              <Field label={currencyFixed ? "Currency, fixed once there are tickets" : "Currency"}>
                <select value={draft.currency} onChange={(e) => set({ currency: e.target.value })} required disabled={currencyFixed} className={SELECT}>
                  <option value="">Choose a currency</option>
                  {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid gap-5 xl:grid-cols-2">
              <Choices legend="Who pays the booking fee" name="feeModel" options={FEE_MODELS} value={draft.feeModel} onChange={(feeModel) => set({ feeModel })} />
              <div className="flex flex-col gap-3">
                <Choices
                  legend="When buyers can get their money back"
                  name="refundPolicy"
                  options={REFUND_POLICIES}
                  value={draft.refundPolicy}
                  disabled={refundsFixed !== null}
                  onChange={(refundPolicy) => set({ refundPolicy })}
                />
                {draft.refundPolicy === "REFUND_UNTIL_CUTOFF" && (
                  <Field label="Hours before the start">
                    <input value={draft.cutoffHours} onChange={(e) => set({ cutoffHours: e.target.value })} inputMode="numeric" required disabled={refundsFixed !== null} autoComplete="off" className={INPUT} />
                  </Field>
                )}
                <p className="text-[13px] leading-[18px] text-muted">{refundsFixed ?? "This can't change once someone has bought a ticket."}</p>
              </div>
            </div>
          </>
        )}
        {error && <Notice tone="red" role="alert">{error}</Notice>}
        {saved && !busy && <Notice tone="green" role="status">Saved.</Notice>}
        <button type="submit" disabled={busy} className={`self-start ${PRIMARY}`}>{busy ? "Saving…" : "Save"}</button>
      </form>
    </Card>
  );
}

export interface TicketRow {
  id: string;
  name: string;
  /** "£12.00, 86 of 120 sold" */
  detail: string;
  look: StatusLook;
  start: TicketDraft;
  /** Whether nobody has bought or reserved one, so that it can go away completely. */
  removable: boolean;
}

/** The tickets of an event. One form is open at a time. */
export function TicketList({ eventId, currency, zone, blank, tickets, editable }: {
  eventId: string;
  currency: string;
  /** Whose clock the sale times are on, e.g. "London". */
  zone: string;
  blank: TicketDraft;
  tickets: TicketRow[];
  editable: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const close = () => setOpen(null);
  return (
    <Card title="Tickets" aside={<span className="text-[13px] text-muted">Prices in {currency}</span>} flush>
      {tickets.length === 0 && open !== "new" && <Empty title="No tickets yet">Add one, such as Adult, Child or Family of four.</Empty>}
      <ul className="divide-y divide-line">
        {tickets.map((t) => (
          <li key={t.id} className="flex flex-col gap-4 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              <div className="min-w-0 flex-[1_1_200px]">
                <p className="flex flex-wrap items-center gap-2.5 text-[15px] font-semibold text-ink">{t.name} <Status look={t.look} /></p>
                <p className="mt-0.5 text-[13px] text-ink-soft">{t.detail}</p>
              </div>
              {editable && open !== t.id && (
                <button type="button" onClick={() => setOpen(t.id)} className={SECONDARY}>
                  Change<span className="sr-only"> {t.name}</span>
                </button>
              )}
            </div>
            {open === t.id && <TicketForm eventId={eventId} typeId={t.id} start={t.start} zone={zone} removable={t.removable} close={close} />}
          </li>
        ))}
        {open === "new" && (
          <li className="px-5 py-4">
            <h3 className="mb-4 text-[15px] font-semibold text-ink">New ticket</h3>
            <TicketForm eventId={eventId} typeId={null} start={blank} zone={zone} removable={false} close={close} />
          </li>
        )}
      </ul>
      {editable && open !== "new" && (
        <div className="border-t border-line px-5 py-4">
          <button type="button" onClick={() => setOpen("new")} className={tickets.length === 0 ? PRIMARY : SECONDARY}>Add a ticket</button>
        </div>
      )}
    </Card>
  );
}

function TicketForm({ eventId, typeId, start, zone, removable, close }: {
  eventId: string;
  /** Null for a new ticket. */
  typeId: string | null;
  start: TicketDraft;
  zone: string;
  removable: boolean;
  close: () => void;
}) {
  const [draft, setDraft] = useState(start);
  const { error, busy, run } = useChange();
  const set = (change: Partial<TicketDraft>) => setDraft((d) => ({ ...d, ...change }));
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveTicket(eventId, typeId, draft), close);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Field label="Name">
          <input value={draft.name} onChange={(e) => set({ name: e.target.value })} required maxLength={150} className={INPUT} />
        </Field>
        <Field label="Price, 0 for free">
          <input value={draft.price} onChange={(e) => set({ price: e.target.value })} required inputMode="decimal" autoComplete="off" className={INPUT} />
        </Field>
        <Field label="How many there are">
          <input value={draft.quantity} onChange={(e) => set({ quantity: e.target.value })} required inputMode="numeric" autoComplete="off" className={INPUT} />
        </Field>
        <Field label="Most in one order">
          <input value={draft.maxPerOrder} onChange={(e) => set({ maxPerOrder: e.target.value })} required inputMode="numeric" autoComplete="off" className={INPUT} />
        </Field>
      </div>
      <Field label="What it includes, optional">
        <input value={draft.description} onChange={(e) => set({ description: e.target.value })} maxLength={500} className={INPUT} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={typeId ? "Sale starts" : "Sale starts, empty for now"}>
          <input type="datetime-local" value={draft.salesStart} onChange={(e) => set({ salesStart: e.target.value })} required={typeId !== null} className={DATE} />
        </Field>
        <Field label={typeId ? "Sale ends" : "Sale ends, empty for the start of the event"}>
          <input type="datetime-local" value={draft.salesEnd} onChange={(e) => set({ salesEnd: e.target.value })} required={typeId !== null} className={DATE} />
        </Field>
      </div>
      <p className="text-[13px] text-muted">Times are in {zone} time, like the event.</p>
      {typeId && <Tick label="People can buy this ticket" detail="Turn it off to stop selling it. Tickets that are sold stay valid." checked={draft.active} onChange={(active) => set({ active })} />}
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={PRIMARY}>{busy ? "Saving…" : typeId ? "Save ticket" : "Add ticket"}</button>
        <button type="button" disabled={busy} onClick={close} className={SECONDARY}>Cancel</button>
        {typeId && removable && (
          <button type="button" disabled={busy} onClick={() => run(() => removeTicket(eventId, typeId), close)} className="min-h-11 px-3 text-sm font-semibold text-rose-700 hover:underline disabled:opacity-60">
            Remove ticket
          </button>
        )}
      </div>
    </form>
  );
}
