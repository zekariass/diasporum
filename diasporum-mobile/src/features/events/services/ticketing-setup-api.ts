/**
 * Organiser ticketing setup API — EventTicketingController (/api/v1):
 * settings (ticketed, currency, fees, refund policy), ticket types and promo
 * codes. Separate from ticket-api.ts (the buyer controller). Every call is
 * authenticated and manager-only (403 NOT_EVENT_ORGANIZER otherwise).
 */

import type { ApiClient } from "@/core/api/api-client";
import type {
  PromoCode,
  PromoCodeInput,
  TicketingSettings,
  TicketingSettingsUpdate,
  TicketType,
  TicketTypeInput,
} from "../types/ticket-types";

const AUTH = { authenticated: true } as const;

export function createTicketingSetupApi(client: ApiClient) {
  const base = (eventId: string) => `/api/v1/events/${eventId}/ticketing`;
  return {
    settings: (eventId: string) => client.get<TicketingSettings>(base(eventId), AUTH),

    updateSettings: (eventId: string, req: TicketingSettingsUpdate) =>
      client.put<TicketingSettings>(base(eventId), req, AUTH),

    /** Every type, including paused ones (the buyer list only has active). */
    ticketTypes: (eventId: string) =>
      client.get<{ items: TicketType[] }>(`${base(eventId)}/ticket-types`, AUTH),

    createTicketType: (eventId: string, req: TicketTypeInput) =>
      client.post<TicketType>(`${base(eventId)}/ticket-types`, req, AUTH),

    updateTicketType: (eventId: string, typeId: string, req: TicketTypeInput) =>
      client.patch<TicketType>(`${base(eventId)}/ticket-types/${typeId}`, req, AUTH),

    /** `deleted: false` = the type had reservations/sales and was paused instead. */
    deleteTicketType: (eventId: string, typeId: string) =>
      client.delete<{ deleted: boolean }>(`${base(eventId)}/ticket-types/${typeId}`, AUTH),

    promoCodes: (eventId: string) =>
      client.get<{ items: PromoCode[] }>(`${base(eventId)}/promo-codes`, AUTH),

    createPromoCode: (eventId: string, req: PromoCodeInput) =>
      client.post<PromoCode>(`${base(eventId)}/promo-codes`, req, AUTH),

    /** Replaces the code: a limit, end date or ticket list left out is taken away. */
    updatePromoCode: (eventId: string, promoId: string, req: PromoCodeInput) =>
      client.put<PromoCode>(`${base(eventId)}/promo-codes/${promoId}`, req, AUTH),

    /** `deleted: false` = the code was used and was deactivated instead. */
    deletePromoCode: (eventId: string, promoId: string) =>
      client.delete<{ deleted: boolean }>(`${base(eventId)}/promo-codes/${promoId}`, AUTH),
  };
}

export type TicketingSetupApi = ReturnType<typeof createTicketingSetupApi>;
