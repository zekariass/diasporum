/**
 * Server-priced total for the current ticket selection. An optional promo code
 * is priced too (checked, not used up); a code the server refuses comes back as
 * `error` so the checkout can say so next to the field.
 */
import { useEffect, useState } from "react";

import type { TicketApi } from "../services/ticket-api";
import type { TicketQuote } from "../types/ticket-types";

interface QuoteState {
  key: string;
  quote: TicketQuote | null;
  failed: boolean;
  error: unknown;
}

/** Wait this long after the last keystroke before pricing a typed promo code. */
const PROMO_DEBOUNCE_MS = 500;

export function useTicketQuote(
  api: TicketApi,
  eventId: string,
  ticketTypeId: string | null,
  quantity: number,
  promoCode?: string,
) {
  const [state, setState] = useState<QuoteState | null>(null);
  const promo = promoCode?.trim().toUpperCase() || "";
  const key = ticketTypeId && quantity > 0 ? `${ticketTypeId}:${quantity}:${promo}` : "";

  useEffect(() => {
    if (!ticketTypeId || quantity <= 0) return;
    let live = true;
    const request = `${ticketTypeId}:${quantity}:${promo}`;
    const run = () =>
      api
        .quote(eventId, ticketTypeId, quantity, promo || undefined)
        .then((quote) => {
          if (live) setState({ key: request, quote, failed: false, error: null });
        })
        .catch((error: unknown) => {
          if (live) setState({ key: request, quote: null, failed: true, error });
        });
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (promo) timer = setTimeout(() => void run(), PROMO_DEBOUNCE_MS);
    else void run();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [api, eventId, ticketTypeId, quantity, promo]);

  // A quote for an earlier selection is never shown against the current one.
  return state && state.key === key ? state : { key, quote: null, failed: false, error: null };
}
