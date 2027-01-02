/**
 * Organiser ticketing setup: exact paths/bodies against
 * EventTicketingController, and the draft → request helpers.
 */
import { ApiError } from "@/core/api/api-error";
import { createTicketingSetupApi } from "@/features/events/services/ticketing-setup-api";
import type { PromoCode, TicketType } from "@/features/events/types/ticket-types";
import {
  CANCEL_EVENT_EXPLANATION,
  FEE_RECEIVE_NOTE,
  REFUND_FREEZE_WARNING,
  REFUND_LOCKED_NOTICE,
  currencyDigits,
  currencyPausedForPaidSales,
  DEFAULT_TICKET_CURRENCIES,
  ticketCurrencyOptions,
  feePreviewFromQuote,
  promoErrors,
  ticketTypeErrors,
  ticketTypeWindowLabel,
  emptyPromoDraft,
  emptyTicketTypeDraft,
  parseMoney,
  promoDiscountLabel,
  draftFromPromo,
  draftFromTicketType,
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
    // PUT, not PATCH: PATCH keeps the limits and end date that were emptied.
    await api.updatePromoCode("e1", "p1", { discountValue: 10, maxUses: null, active: true });
    expect(client.put).toHaveBeenCalledWith(
      "/api/v1/events/e1/ticketing/promo-codes/p1",
      { discountValue: 10, maxUses: null, active: true },
      AUTH,
    );
    expect(client.patch).not.toHaveBeenCalled();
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

describe("ticketTypeRequest on fields that were emptied", () => {
  const startsAt = "2099-06-01T18:00:00Z";

  it("clears the description instead of keeping the old one", () => {
    const stored = type({ description: "Includes dinner" });
    const d = draftFromTicketType(stored);
    expect(ticketTypeRequest(d, stored, "GBP", startsAt)).toMatchObject({ body: { description: "Includes dinner" } });
    expect(ticketTypeRequest({ ...d, description: " " }, stored, "GBP", startsAt)).toMatchObject({ body: { description: "" } });
  });

  it("sells from now until the event starts, and leaves untouched dates alone", () => {
    const stored = type({ salesStartAt: "2099-02-01T00:00:00Z", salesEndAt: "2099-03-01T00:00:00Z" });
    const d = draftFromTicketType(stored);
    const same = ticketTypeRequest(d, stored, "GBP", startsAt);
    expect(same.ok && ("salesStartAt" in same.body || "salesEndAt" in same.body)).toBe(false);
    const emptied = ticketTypeRequest({ ...d, salesStartDate: "", salesEndDate: "" }, stored, "GBP", startsAt);
    expect(emptied).toMatchObject({ ok: true, body: { salesEndAt: startsAt } });
    const start = emptied.ok ? new Date(emptied.body.salesStartAt ?? 0).getTime() : 0;
    expect(Math.abs(start - Date.now())).toBeLessThan(5000);
  });

  it("has no new start to send when it is on sale already", () => {
    const stored = type();
    const res = ticketTypeRequest({ ...draftFromTicketType(stored), salesStartDate: "" }, stored, "GBP", startsAt);
    expect(res.ok && "salesStartAt" in res.body).toBe(false);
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

  it("keeps an untouched end date to the second, and leaves it out once emptied", () => {
    const stored = promo({ validUntil: "2099-06-01T10:30:00Z", applicableTicketTypeIds: ["t1"] });
    const d = draftFromPromo(stored);
    expect(promoRequest(d, stored)).toEqual({
      ok: true,
      body: {
        discountValue: 10,
        maxUses: 50,
        maxUsesPerUser: 1,
        applicableTicketTypeIds: ["t1"],
        validUntil: "2099-06-01T10:30:00Z",
        active: true,
      },
    });
    const emptied = { ...d, maxUses: "", maxUsesPerUser: "", ticketTypeIds: [], validUntilDate: "" };
    expect(promoRequest(emptied, stored)).toEqual({
      ok: true,
      body: { discountValue: 10, maxUses: null, maxUsesPerUser: null, applicableTicketTypeIds: null, active: true },
    });
    const moved = promoRequest({ ...d, validUntilDate: "2099-07-01" }, stored);
    expect(moved.ok && moved.body.validUntil).toBe(new Date(2099, 6, 1, 23, 59).toISOString());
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

describe("money by currency", () => {
  it("uses the currency's decimals, capped at the backend's two", () => {
    expect(currencyDigits("GBP")).toBe(2);
    expect(currencyDigits("JPY")).toBe(0);
    expect(currencyDigits("KWD")).toBe(2);
    expect(currencyDigits(null)).toBe(2);
    expect(currencyDigits("not-a-currency")).toBe(2);
  });

  it("accepts only whole numbers for currencies without decimals", () => {
    expect(parseMoney("1500", 0)).toBe(1500);
    expect(parseMoney("1500.5", 0)).toBeNaN();
    expect(parseMoney("12.5", 2)).toBe(12.5);
  });

  it("explains the price rule per currency", () => {
    const d = { ...emptyTicketTypeDraft(), name: "GA", price: "10.50", quantity: "10", maxPerOrder: "4" };
    expect(ticketTypeRequest(d, undefined, "JPY")).toMatchObject({ ok: false, errors: { price: expect.stringMatching(/whole-number/) } });
    expect(ticketTypeRequest(d, undefined, "GBP")).toMatchObject({ ok: true, body: { priceAmount: 10.5 } });
  });
});

describe("ticket type field errors", () => {
  const base = { ...emptyTicketTypeDraft(), name: "GA", price: "10", quantity: "20", maxPerOrder: "4" };

  it("reports each problem on its own field in friendly words", () => {
    const errors = ticketTypeErrors({ ...base, name: "", price: "abc", quantity: "0", maxPerOrder: "0" });
    expect(Object.keys(errors).sort()).toEqual(["maxPerOrder", "name", "price", "quantity"]);
    expect(errors.name).toBe("Give the ticket type a name.");
    for (const message of Object.values(errors)) expect(message).not.toMatch(/[A-Z_]{6,}/);
  });

  it("does not let one buyer take more than exist", () => {
    expect(ticketTypeErrors({ ...base, quantity: "3", maxPerOrder: "5" }).maxPerOrder).toMatch(/more than the tickets available/);
  });

  it("requires sales to close after they open", () => {
    const errors = ticketTypeErrors({ ...base, salesStartDate: "2099-06-10", salesEndDate: "2099-06-01" });
    expect(errors.salesEnd).toBe("Sales must close after they open.");
    expect(ticketTypeErrors({ ...base, salesStartDate: "2099-06-01", salesEndDate: "2099-06-10" })).toEqual({});
  });

  it("only sends sales dates that were set or changed", () => {
    const withStart = ticketTypeRequest({ ...base, salesStartDate: "2099-06-01", salesEndDate: "2099-06-10" });
    expect(withStart).toMatchObject({ ok: true, body: { salesStartAt: expect.any(String), salesEndAt: expect.any(String) } });
    const unchanged = ticketTypeRequest(
      { ...base, quantity: "50", salesStartDate: "", salesEndDate: "" },
      type({ salesStartAt: null, salesEndAt: null }),
    );
    expect(unchanged.ok && "salesStartAt" in unchanged.body).toBe(false);
  });

  it("summarises the sales window for the list", () => {
    expect(ticketTypeWindowLabel({ salesStartAt: null, salesEndAt: null })).toBe("");
  });
});

describe("promo field errors", () => {
  it("keeps per-user limits within the total limit", () => {
    const d = { ...emptyPromoDraft(), code: "EARLY", value: "10", maxUses: "5", maxUsesPerUser: "9" };
    expect(promoErrors(d).maxUsesPerUser).toBeTruthy();
    expect(promoErrors({ ...d, maxUsesPerUser: "2" })).toEqual({});
  });

  it("checks percentage and code length on the right fields", () => {
    const errors = promoErrors({ ...emptyPromoDraft(), code: "x", value: "150" });
    expect(errors.code).toBeTruthy();
    expect(errors.value).toBeTruthy();
  });
});

describe("fee preview", () => {
  it("shows the organiser's takings exactly when the buyer pays the fee", () => {
    expect(
      feePreviewFromQuote({ subtotalAmount: 10, platformFeeAmount: 1.2, totalAmount: 11.2, feePaidBy: "BUYER_PAYS" }),
    ).toEqual({ ticketPrice: 10, bookingFee: 1.2, buyerPays: 11.2, youReceive: 10, feeModel: "BUYER_PAYS" });
  });

  it("does not guess the organiser's share when the fee is absorbed or split", () => {
    expect(
      feePreviewFromQuote({ subtotalAmount: 10, platformFeeAmount: 0, totalAmount: 10, feePaidBy: "ORGANISER_ABSORBS" }).youReceive,
    ).toBeNull();
    expect(
      feePreviewFromQuote({ subtotalAmount: 10, platformFeeAmount: 0.5, totalAmount: 10.5, feePaidBy: "SPLIT" }).youReceive,
    ).toBeNull();
    expect(Object.keys(FEE_RECEIVE_NOTE).sort()).toEqual(["BUYER_PAYS", "ORGANISER_ABSORBS", "SPLIT"]);
  });
});

describe("refund policy and cancellation copy", () => {
  it("warns the policy freezes at the first sale and explains the lock", () => {
    expect(REFUND_FREEZE_WARNING).toMatch(/once a ticket has been sold/i);
    expect(REFUND_LOCKED_NOTICE).toMatch(/locked/i);
  });

  it("tells the organiser paid tickets are refunded automatically on cancellation", () => {
    expect(CANCEL_EVENT_EXPLANATION).toMatch(/refunded/i);
    expect(CANCEL_EVENT_EXPLANATION).toMatch(/automatically/i);
  });

  it("turns REFUND_POLICY_LOCKED into friendly words", () => {
    const err = new ApiError({ code: "CONFLICT", httpStatus: 409, backendCode: "REFUND_POLICY_LOCKED" });
    const msg = setupErrorMessage(err);
    expect(msg).not.toMatch(/REFUND_POLICY_LOCKED/);
    expect(msg).toMatch(/refund policy/i);
  });
});

describe("ticket currency allow-list", () => {
  it("offers the server's list, sorted and upper-cased, or the default when it sends none", () => {
    expect(ticketCurrencyOptions(["usd", "GBP", "gbp"])).toEqual(["GBP", "USD"]);
    expect(ticketCurrencyOptions(undefined)).toEqual(DEFAULT_TICKET_CURRENCIES);
    expect(ticketCurrencyOptions([])).toEqual(DEFAULT_TICKET_CURRENCIES);
    // Currencies that have not passed the live checks are not in the default list.
    for (const c of ["ISK", "UGX", "ETB", "JPY"]) expect(DEFAULT_TICKET_CURRENCIES).not.toContain(c);
  });

  it("flags an event whose currency has left the list, but not a new or listed one", () => {
    expect(currencyPausedForPaidSales("ISK", ["GBP", "USD"])).toBe(true);
    expect(currencyPausedForPaidSales("gbp", ["GBP", "USD"])).toBe(false);
    expect(currencyPausedForPaidSales(null, ["GBP"])).toBe(false);
  });

  it("explains the server refusal in plain words", () => {
    const err = new ApiError({ code: "VALIDATION_ERROR", httpStatus: 400, backendCode: "TICKET_CURRENCY_NOT_SUPPORTED" });
    expect(setupErrorMessage(err)).toMatch(/Choose one of the listed currencies/);
  });
});
