/** Server-priced total for the current ticket selection. */
import { useEffect, useState } from "react";

import type { TicketApi } from "../services/ticket-api";
import type { TicketQuote } from "../types/ticket-types";

interface QuoteState {
  key: string;
  quote: TicketQuote | null;
  failed: boolean;
}

export function useTicketQuote(
  api: TicketApi,
  eventId: string,
  ticketTypeId: string | null,
  quantity: number,
) {
  const [state, setState] = useState<QuoteState | null>(null);
  const key = ticketTypeId && quantity > 0 ? `${ticketTypeId}:${quantity}` : "";

  useEffect(() => {
    if (!ticketTypeId || quantity <= 0) return;
    let live = true;
    const request = `${ticketTypeId}:${quantity}`;
    api
      .quote(eventId, ticketTypeId, quantity)
      .then((quote) => {
        if (live) setState({ key: request, quote, failed: false });
      })
      .catch(() => {
        if (live) setState({ key: request, quote: null, failed: true });
      });
    return () => {
      live = false;
    };
  }, [api, eventId, ticketTypeId, quantity]);

  // A quote for an earlier selection is never shown against the current one.
  return state && state.key === key ? state : { key, quote: null, failed: false };
}
