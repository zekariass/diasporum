/**
 * EventTicketingScreen: turning ticket sales on (currency required), adding a
 * ticket type and a promo code, pausing on delete when a type has sales, and
 * the organiser-only state.
 */
import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import EventTicketingScreen from "@/features/events/screens/event-ticketing-screen";
import { ApiError } from "@/core/api/api-error";

jest.setTimeout(20000);

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("@react-native-community/datetimepicker", () => ({ __esModule: true, default: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ id: "e1" }),
  usePreventRemove: jest.fn(),
  get router() {
    return mockRouter;
  },
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: { me: { id: "me" } } }),
}));

const detail = {
  event: {
    id: "e1",
    title: "Leeds Habesha Night",
    status: "PUBLISHED",
    cancelledAt: null,
    startsAt: "2099-06-01T18:00:00Z",
    timezone: "Europe/London",
  },
  canManage: true,
};

const settings = (over: Record<string, unknown> = {}) => ({
  eventId: "e1",
  ticketed: false,
  currencyCode: null,
  feeModel: null,
  effectiveFeeModel: "BUYER_PAYS",
  refundPolicy: "ORGANISER_DISCRETION",
  refundCutoffHours: null,
  ...over,
});

const ticketType = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  eventId: "e1",
  name: "General admission",
  description: null,
  priceAmount: 15,
  currencyCode: "GBP",
  quantityTotal: 100,
  quantitySold: 3,
  quantityReserved: 0,
  quantityAvailable: 97,
  maxPerOrder: 10,
  salesStartAt: "2026-01-01T00:00:00Z",
  salesEndAt: "2099-06-01T18:00:00Z",
  sortOrder: 0,
  active: true,
  ...over,
});

const promoView = {
  id: "p1",
  eventId: "e1",
  code: "EARLY",
  discountType: "PERCENTAGE",
  discountValue: 10,
  currencyCode: null,
  maxUses: null,
  usedCount: 0,
  maxUsesPerUser: 1,
  applicableTicketTypeIds: null,
  validFrom: "2026-01-01T00:00:00Z",
  validUntil: null,
  active: true,
};

function routeGets(s: Record<string, unknown>, types: unknown[] = [], promos: unknown[] = []) {
  mockClient.get.mockImplementation((path: string) => {
    if (path === "/api/v1/events/e1") return Promise.resolve(detail);
    if (path === "/api/v1/events/e1/ticketing") return Promise.resolve(s);
    if (path === "/api/v1/events/e1/ticketing/ticket-types") return Promise.resolve({ items: types });
    if (path === "/api/v1/events/e1/ticketing/promo-codes") return Promise.resolve({ items: promos });
    return Promise.reject(new Error("unexpected " + path));
  });
}

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <EventTicketingScreen />
    </SafeAreaProvider>,
  );
}

const lastByLabel = (label: string) => {
  const all = screen.getAllByLabelText(label);
  return all[all.length - 1];
};

beforeEach(() => jest.clearAllMocks());

describe("EventTicketingScreen", () => {
  it("only offers the currencies the platform allows, with no free-text code", async () => {
    routeGets(settings({ allowedCurrencies: ["GBP", "USD"] }));
    await mount();
    expect(await screen.findByText("Leeds Habesha Night")).toBeTruthy();
    await fireEvent(screen.getByLabelText("Sell tickets"), "valueChange", true);
    await fireEvent.press(screen.getByRole("button", { name: "Currency" }));
    expect(await screen.findByRole("radio", { name: "GBP" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "USD" })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "ETB" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "EUR" })).toBeNull();
    expect(screen.queryByLabelText("Other currency")).toBeNull();
  });

  it("tells the organiser when the event's currency is paused for paid sales", async () => {
    // With ticket types the currency is also locked; the paused notice is the one that matters.
    routeGets(settings({ ticketed: true, currencyCode: "ISK", allowedCurrencies: ["GBP", "USD"] }), [ticketType()]);
    await mount();
    expect(await screen.findByText(/Paid tickets can't be sold in this currency right now/)).toBeTruthy();
  });

  it("turns ticket sales on with a currency", async () => {
    routeGets(settings());
    mockClient.put.mockResolvedValue(settings({ ticketed: true, currencyCode: "GBP" }));
    await mount();
    expect(await screen.findByText("Leeds Habesha Night")).toBeTruthy();
    await fireEvent(screen.getByLabelText("Sell tickets"), "valueChange", true);
    await fireEvent.press(screen.getByLabelText("Save settings"));
    expect(screen.getByText(/Choose the currency/)).toBeTruthy();
    expect(mockClient.put).not.toHaveBeenCalled();

    // Currency is picked from an option sheet opened by the "Currency" field.
    await fireEvent.press(screen.getByRole("button", { name: "Currency" }));
    await fireEvent.press(await screen.findByRole("radio", { name: "GBP" }));
    await fireEvent.press(screen.getByLabelText("Save settings"));
    expect(mockClient.put).toHaveBeenCalledWith(
      "/api/v1/events/e1/ticketing",
      {
        ticketed: true,
        currencyCode: "GBP",
        feeModel: null,
        refundPolicy: "ORGANISER_DISCRETION",
        refundCutoffHours: null,
      },
      { authenticated: true },
    );
    expect(await screen.findByLabelText("Add ticket type")).toBeTruthy();
  });

  it("adds a ticket type and a promo code", async () => {
    routeGets(settings({ ticketed: true, currencyCode: "GBP" }));
    mockClient.post.mockImplementation((path: string) =>
      path.endsWith("/ticket-types")
        ? Promise.resolve(ticketType({ quantitySold: 0, quantityAvailable: 100 }))
        : Promise.resolve(promoView),
    );
    await mount();
    await fireEvent.press(await screen.findByLabelText("Add ticket type"));
    await fireEvent.changeText(screen.getByLabelText("Name"), "General admission");
    await fireEvent.changeText(screen.getByLabelText("Price (GBP)"), "15");
    await fireEvent.changeText(screen.getByLabelText("Tickets available"), "100");
    await fireEvent.press(lastByLabel("Add ticket type"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/events/e1/ticketing/ticket-types",
        { name: "General admission", description: null, priceAmount: 15, quantityTotal: 100, maxPerOrder: 10 },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText(/0 sold · 100 left of 100/)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Add promo code"));
    await fireEvent.changeText(screen.getByLabelText("Code"), "early");
    await fireEvent.changeText(screen.getByLabelText("Discount (%)"), "10");
    await fireEvent.press(lastByLabel("Add promo code"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/events/e1/ticketing/promo-codes",
        {
          code: "EARLY",
          discountType: "PERCENTAGE",
          discountValue: 10,
          maxUses: null,
          maxUsesPerUser: 1,
          applicableTicketTypeIds: null,
        },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText("10% off · Used 0 times")).toBeTruthy();
  });

  it("takes a promo code's limits away when they are emptied", async () => {
    const stored = { ...promoView, maxUses: 50, usedCount: 5 };
    routeGets(settings({ ticketed: true, currencyCode: "GBP" }), [ticketType()], [stored]);
    mockClient.put.mockResolvedValue({ ...stored, maxUses: null, maxUsesPerUser: null });
    await mount();
    await fireEvent.press(await screen.findByText("EARLY"));
    await fireEvent.changeText(screen.getByLabelText("Total uses (optional)"), "");
    await fireEvent.changeText(screen.getByLabelText("Uses per person (optional)"), "");
    await fireEvent.press(lastByLabel("Save changes"));
    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/events/e1/ticketing/promo-codes/p1",
        { discountValue: 10, maxUses: null, maxUsesPerUser: null, applicableTicketTypeIds: null, active: true },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText("10% off · Used 5 times")).toBeTruthy();
  });

  it("shows the server's reason when saving a ticket type fails", async () => {
    routeGets(settings({ ticketed: true, currencyCode: "GBP" }));
    mockClient.post.mockRejectedValue(
      new ApiError({ code: "VALIDATION_ERROR", httpStatus: 400, backendCode: "TICKET_PRICE_INVALID" }),
    );
    await mount();
    await fireEvent.press(await screen.findByLabelText("Add ticket type"));
    await fireEvent.changeText(screen.getByLabelText("Name"), "VIP");
    await fireEvent.changeText(screen.getByLabelText("Price (GBP)"), "40");
    await fireEvent.changeText(screen.getByLabelText("Tickets available"), "10");
    await fireEvent.press(lastByLabel("Add ticket type"));
    expect(await screen.findByText("That price isn't valid for this currency.")).toBeTruthy();
  });

  it("pauses a ticket type with sales instead of deleting it, and locks the currency", async () => {
    routeGets(settings({ ticketed: true, currencyCode: "GBP" }), [ticketType()]);
    mockClient.delete.mockResolvedValue({ deleted: false });
    const confirm = jest
      .spyOn(Alert, "alert")
      .mockImplementation((_t, _m, buttons) => buttons?.find((b) => b.style === "destructive")?.onPress?.());
    await mount();
    expect(await screen.findByText("General admission")).toBeTruthy();
    expect(screen.getByText(/Locked because ticket types already use it/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Delete General admission"));
    expect(confirm.mock.calls[0][1]).toMatch(/paused instead of deleted/);
    expect(mockClient.delete).toHaveBeenCalledWith(
      "/api/v1/events/e1/ticketing/ticket-types/t1",
      { authenticated: true },
    );
    expect(await screen.findByText("Paused")).toBeTruthy();
    confirm.mockRestore();
  });

  it("explains that only organisers can manage tickets", async () => {
    mockClient.get.mockRejectedValue(
      new ApiError({ code: "FORBIDDEN", httpStatus: 403, backendCode: "NOT_EVENT_ORGANIZER" }),
    );
    await mount();
    expect(await screen.findByText("Organisers only")).toBeTruthy();
  });

  it("locks the refund policy once tickets are sold and says why", async () => {
    routeGets(settings({ ticketed: true, currencyCode: "GBP" }), [ticketType({ quantitySold: 3 })]);
    await mount();
    expect(await screen.findByLabelText("Refund policy is locked")).toBeTruthy();
    expect(screen.getByText(/refund policy is locked/i)).toBeTruthy();
    // No policy choices to tap while locked.
    expect(screen.queryByLabelText("No refunds")).toBeNull();
  });

  it("warns that the refund policy freezes at the first sale while nothing is sold yet", async () => {
    routeGets(settings({ ticketed: true, currencyCode: "GBP" }), [ticketType({ quantitySold: 0, quantityAvailable: 100 })]);
    await mount();
    expect(await screen.findByText(/once a ticket has been sold the refund policy is locked/i)).toBeTruthy();
    expect(screen.queryByLabelText("Refund policy is locked")).toBeNull();
  });

  it("explains that cancelling refunds paid tickets automatically", async () => {
    routeGets(settings({ ticketed: true, currencyCode: "GBP" }));
    await mount();
    expect(await screen.findByText(/every paid ticket is refunded to the buyer automatically/i)).toBeTruthy();
  });

  it("shows friendly words when the server refuses a locked refund policy", async () => {
    routeGets(settings({ ticketed: true, currencyCode: "GBP" }));
    mockClient.put.mockRejectedValue(
      new ApiError({ code: "CONFLICT", httpStatus: 409, backendCode: "REFUND_POLICY_LOCKED" }),
    );
    await mount();
    await fireEvent.press(await screen.findByLabelText("No refunds"));
    await fireEvent.press(screen.getByLabelText("Save settings"));
    expect((await screen.findAllByText(/refund policy is locked/i)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/REFUND_POLICY_LOCKED/)).toBeNull();
  });
});
