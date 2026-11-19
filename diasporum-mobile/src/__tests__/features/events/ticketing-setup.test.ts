/**
 * Organiser ticketing setup: exact paths/bodies against
 * EventTicketingController, and the draft → request helpers.
 */
import { ApiError } from "@/core/api/api-error";
import { createTicketingSetupApi } from "@/features/events/services/ticketing-setup-api";
import type { PromoCode, TicketType } from "@/features/events/types/ticket-types";
import {
  emptyPromoDraft,
  emptyTicketTypeDraft,
  parseMoney,
  promoDiscountLabel,
  promoRequest,
  setupErrorMessage,
  ticketTypeRequest,
} from "@/features/events/utils/ticketing-setup";

const client = {
  get: jest.fn(() => Promise.resolve({})),
  post: jest.fn(() => Promise.resolve({})),
  put: jest.fn(() => Promise.resolve({})),
  patch: jest.fn(() => Promise.resolve({})),
  delete: jest.fn(() => Promise.resolve({})),
};
const api = createTicketingSetupApi(client as never);
const AUTH = { authenticated: true };

beforeEach(() => jest.clearAllMocks());

describe("ticketingSetupApi", () => {
  it("reads and writes settings", async () => {
    await api.settings("e1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/events/e1/ticketing", AUTH);
    await api.updateSettings("e1", { ticketed: true, currencyCode: "GBP", refundPolicy: "NO_REFUNDS" });
    expect(client.put).toHaveBeenCalledWith(
      "/api/v1/events/e1/ticketing",
      { ticketed: true, currencyCode: "GBP", refundPolicy: "NO_REFUNDS" },
      AUTH,
    );
  });

  it("manages ticket types", async () => {
    await api.ticketTypes("e1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/events/e1/ticketing/ticket-types", AUTH);
    await api.createTicketType("e1", { name: "GA", priceAmount: 10, quantityTotal: 50 });
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/events/e1/ticketing/ticket-types",
      { name: "GA", priceAmount: 10, quantityTotal: 50 },
      AUTH,
    );
    await api.updateTicketType("e1", "t1", { active: false });
    expect(client.patch).toHaveBeenCalledWith(
      "/api/v1/events/e1/ticketing/ticket-types/t1",
      { active: false },
      AUTH,
    );
    await api.deleteTicketType("e1", "t1");
    expect(client.delete).toHaveBeenCalledWith("/api/v1/events/e1/ticketing/ticket-types/t1", AUTH);
  });

  it("manages promo codes", async () => {
    await api.promoCodes("e1");
    expect(client.get).toHaveBeenCalledWith("/api/v1/events/e1/ticketing/promo-codes", AUTH);
    await api.createPromoCode("e1", { code: "EARLY", discountType: "PERCENTAGE", discountValue: 10 });
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/events/e1/ticketing/promo-codes",
      { code: "EARLY", discountType: "PERCENTAGE", discountValue: 10 },
      AUTH,
    );
    await api.updatePromoCode("e1", "p1", { active: false });
    expect(client.patch).toHaveBeenCalledWith("/api/v1/events/e1/ticketing/promo-codes/p1", { active: false }, AUTH);
    await api.deletePromoCode("e1", "p1");
    expect(client.delete).toHaveBeenCalledWith("/api/v1/events/e1/ticketing/promo-codes/p1", AUTH);
  });
});

describe("parseMoney", () => {
  it("accepts up to two decimals and a comma separator", () => {
    expect(parseMoney("12")).toBe(12);
    expect(parseMoney("12,5")).toBe(12.5);
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("12.345")).toBeNaN();
    expect(parseMoney("-1")).toBeNaN();
  });
});

const type = (over: Partial<TicketType> = {}): TicketType => ({
  id: "t1",
  eventId: "e1",
  name: "GA",
  description: null,
  priceAmount: 10,
  currencyCode: "GBP",
  quantityTotal: 50,
  quantitySold: 8,
  quantityReserved: 2,
  quantityAvailable: 40,
  maxPerOrder: 10,
  salesStartAt: "2026-01-01T00:00:00Z",
  salesEndAt: "2099-01-01T00:00:00Z",
  sortOrder: 0,
  active: true,
  ...over,
});

describe("ticketTypeRequest", () => {
  it("builds a create body and rejects missing fields", () => {
    const d = { ...emptyTicketTypeDraft(), name: " Early bird ", price: "15.50", quantity: "100" };
    expect(ticketTypeRequest(d)).toEqual({
      ok: true,
      body: { name: "Early bird", description: null, priceAmount: 15.5, quantityTotal: 100, maxPerOrder: 10 },
    });
    expect(ticketTypeRequest({ ...d, name: "" })).toMatchObject({ ok: false });
    expect(ticketTypeRequest({ ...d, price: "abc" })).toMatchObject({ ok: false });
    expect(ticketTypeRequest({ ...d, quantity: "0" })).toMatchObject({ ok: false });
  });

  it("makes free tickets price 0 and refuses a quantity below sold + held", () => {
    const d = { ...emptyTicketTypeDraft(), name: "Free", free: true, quantity: "20" };
    expect(ticketTypeRequest(d)).toMatchObject({ ok: true, body: { priceAmount: 0 } });
    const edit = { ...emptyTicketTypeDraft(), name: "GA", price: "10", quantity: "9", active: false };
    const res = ticketTypeRequest(edit, type());
    expect(res).toMatchObject({ ok: false });
    expect(ticketTypeRequest({ ...edit, quantity: "10" }, type())).toMatchObject({
      ok: true,
      body: { quantityTotal: 10, active: false },
    });
  });
});

const promo = (over: Partial<PromoCode> = {}): PromoCode => ({
  id: "p1",
  eventId: "e1",
  code: "EARLY",
  discountType: "PERCENTAGE",
  discountValue: 10,
  currencyCode: null,
  maxUses: 50,
  usedCount: 5,
  maxUsesPerUser: 1,
  applicableTicketTypeIds: null,
  validFrom: "2026-01-01T00:00:00Z",
  validUntil: null,
  active: true,
  ...over,
});

describe("promoRequest", () => {
  it("builds a create body with code and type", () => {
    const d = { ...emptyPromoDraft(), code: "early-25", value: "25", ticketTypeIds: ["t1"] };
    expect(promoRequest(d)).toEqual({
      ok: true,
      body: {
        code: "EARLY-25",
        discountType: "PERCENTAGE",
        discountValue: 25,
        maxUses: null,
        maxUsesPerUser: 1,
        applicableTicketTypeIds: ["t1"],
      },
    });
    expect(promoRequest({ ...d, value: "150" })).toMatchObject({ ok: false });
    expect(promoRequest({ ...d, code: "x" })).toMatchObject({ ok: false });
  });

  it("omits code/type on edit and refuses a limit below the used count", () => {
    const d = { ...emptyPromoDraft(), code: "EARLY", value: "10", maxUses: "3", active: false };
    expect(promoRequest(d, promo())).toMatchObject({ ok: false });
    const ok = promoRequest({ ...d, maxUses: "" }, promo());
    expect(ok).toMatchObject({ ok: true, body: { discountValue: 10, maxUses: null, active: false } });
    expect(ok.ok && "code" in ok.body).toBe(false);
  });

  it("labels discounts", () => {
    expect(promoDiscountLabel(promo(), null)).toBe("10% off");
    expect(promoDiscountLabel(promo({ discountType: "FIXED_AMOUNT", discountValue: 5 }), "GBP")).toMatch(/5\.00 off$/);
  });
});

describe("setupErrorMessage", () => {
  it("uses setup copy for shared codes", () => {
    const err = new ApiError({ code: "VALIDATION_ERROR", httpStatus: 400, backendCode: "TICKET_QUANTITY_INVALID" });
    expect(setupErrorMessage(err)).toBe("Enter how many tickets are available (at least 1).");
    const locked = new ApiError({ code: "VALIDATION_ERROR", httpStatus: 409, backendCode: "TICKET_CURRENCY_LOCKED" });
    expect(setupErrorMessage(locked)).toMatch(/currency can't change/);
  });
});
