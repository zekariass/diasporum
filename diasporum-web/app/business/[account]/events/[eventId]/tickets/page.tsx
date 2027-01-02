import type { Metadata } from "next";
import { Suspense } from "react";
import { publishEvent } from "../../actions";
import { ActionForm } from "@/components/business/action-form";
import { TicketList, TicketSettingsForm, type TicketRow } from "@/components/business/ticket-forms";
import { Notice, PageBody, PageHeader, PageSkeleton } from "@/components/business/ui";
import { managesEventMoney, requireAccount, requireEvent, signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { zoneName } from "@/lib/business/event-time";
import { count } from "@/lib/business/format";
import { accountPath, safeTimezone } from "@/lib/business/paths";
import { draftFromTicket, ticketPrice, ticketState } from "@/lib/business/tickets";

export const metadata: Metadata = { title: "Ticket types" };

type Props = PageProps<"/business/[account]/events/[eventId]/tickets">;

export default function TicketsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Tickets {...props} />
    </Suspense>
  );
}

async function Tickets({ params }: Props) {
  const { account: accountId, eventId } = await params;
  const account = await requireAccount(accountId);
  const { event } = await requireEvent(account, eventId);
  const [settings, types, summary] = await signedIn(() => Promise.all([
    api.ticketSettings(event.id), api.ticketTypes(event.id), api.ticketSummary(event.id),
  ]));

  const now = new Date();
  const timezone = safeTimezone(event.timezone);
  const over = new Date(event.endsAt ?? event.startsAt) < now;
  const editable = !event.cancelledAt && !over;
  const closed = event.status !== "PUBLISHED" || !settings.ticketed || !editable;
  const currency = settings.currencyCode;
  const rows = types.map((t): TicketRow => ({
    id: t.id,
    name: t.name,
    detail: [
      ticketPrice(t.priceAmount, t.currencyCode),
      `${count(t.quantitySold)} of ${count(t.quantityTotal)} sold`,
      ...(t.quantityReserved > 0 ? [`${count(t.quantityReserved)} being bought`] : []),
    ].join(", "),
    look: ticketState(t, timezone, now, closed),
    start: draftFromTicket(t, timezone),
    removable: t.quantitySold + t.quantityReserved === 0,
  }));

  return (
    <>
      <PageHeader title="Ticket types" description={event.title} back={{ href: accountPath(account.id, "events", { event: event.id }), label: "Back to the event" }}>
        {event.status === "DRAFT" && editable && <ActionForm action={publishEvent.bind(null, event.id)} label="Publish event" busy="Publishing…" />}
      </PageHeader>
      <PageBody>
        {event.cancelledAt ? (
          <Notice tone="red">This event is cancelled, so its tickets can&apos;t be changed.</Notice>
        ) : over ? (
          <Notice>This event is over, so its tickets can&apos;t be changed.</Notice>
        ) : (
          <>
            {event.status === "DRAFT" && settings.ticketed && <Notice>This event is a draft. People can buy tickets once you publish it.</Notice>}
            {!settings.ticketed && types.length > 0 && <Notice tone="amber">Ticket sales are off, so nobody can buy these tickets.</Notice>}
            <TicketSettingsForm
              eventId={event.id}
              start={{
                selling: settings.ticketed, currency: currency ?? "", feeModel: settings.feeModel ?? settings.effectiveFeeModel,
                refundPolicy: settings.refundPolicy, cutoffHours: settings.refundCutoffHours === null ? "" : String(settings.refundCutoffHours),
              }}
              currencies={[...new Set([...settings.allowedCurrencies, ...(currency ? [currency] : [])])].sort()}
              currencyFixed={types.length > 0}
              refundsFixed={summary.ordersPaid > 0
                ? "Tickets are sold, so this can't change any more. Buyers keep the rule they bought under."
                : managesEventMoney(account) ? null : "Only an owner or administrator can change this."}
            />
          </>
        )}
        {currency && (settings.ticketed || types.length > 0) && (
          <TicketList
            eventId={event.id}
            currency={currency}
            zone={zoneName(timezone)}
            blank={draftFromTicket(null, timezone)}
            tickets={rows}
            editable={editable && settings.ticketed}
          />
        )}
        <p className="text-[13px] text-muted">Promo codes, refunds and scanning tickets at the door are in the Diasporum app.</p>
      </PageBody>
    </>
  );
}
