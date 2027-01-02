import { notFound, redirect } from "next/navigation";
import { requireEvent, signedIn, type Account } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { draftFromPromo, newCode, ticketChoices } from "@/lib/business/codes";
import { accountPath, safeTimezone } from "@/lib/business/paths";
import { ticketMoney } from "@/lib/business/tickets";
import { CodeForm } from "./code-form";
import { PageBody, PageHeader } from "./ui";

/** The page to make a promo code (`codeId` null) or change one. */
export async function PromoEditor({ account, eventId, codeId }: { account: Account; eventId: string; codeId: string | null }) {
  const { event } = await requireEvent(account, eventId);
  const [settings, types, codes] = await signedIn(() => Promise.all([
    api.ticketSettings(event.id), api.ticketTypes(event.id), codeId === null ? [] : api.promoCodes(event.id),
  ]));
  const stored = codes.find((c) => c.id === codeId) ?? null;
  if (codeId !== null && !stored) notFound();
  const now = new Date();
  const back = accountPath(account.id, `events/${event.id}/codes`, { open: stored?.id });
  const currency = settings.currencyCode;
  const choices = ticketChoices(types, stored);
  // The list says why: no tickets, or an event that is over or cancelled.
  if (!currency || choices.length === 0 || event.cancelledAt || new Date(event.endsAt ?? event.startsAt) < now) redirect(back);
  const timezone = safeTimezone(event.timezone);
  const ids = choices.map((t) => t.id);
  return (
    <>
      <PageHeader
        title={stored ? `Change ${stored.code}` : "New code"}
        description={`For tickets to ${event.title}`}
        back={{ href: back, label: "Promo codes" }}
      />
      <PageBody>
        <CodeForm
          target={{
            kind: "event", account: account.id, eventId: event.id, codeId: stored?.id ?? null,
            buyerPaysFee: settings.effectiveFeeModel !== "ORGANISER_ABSORBS",
            tickets: choices.map((t) => ({ id: t.id, name: t.name, price: ticketMoney(t.priceAmount, t.currencyCode) })),
          }}
          start={stored ? draftFromPromo(stored, ids, timezone) : newCode(ids, timezone, now)}
          currency={currency}
          back={back}
        />
      </PageBody>
    </>
  );
}
