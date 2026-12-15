import { isValidE164, normalizePhone, parsePhone } from "@/features/shop/utils/phone";
import { manualShipmentInput } from "@/features/shop/utils/manual-shipment";
import { unavailableLabel, unavailableMessage } from "@/features/shop/utils/availability";
import { addressDraftToInput, emptyAddressDraft } from "@/features/shop/components/shop-forms";

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

describe("checkout phone", () => {
  it("treats a blank phone as none, since it is optional", () => {
    expect(parsePhone("")).toEqual({ phone: null });
    expect(parsePhone("   ")).toEqual({ phone: null });
  });

  it("normalises typed separators to E.164", () => {
    expect(parsePhone("+44 7700 900123")).toEqual({ phone: "+447700900123" });
    expect(parsePhone("+1 (415) 555-0100")).toEqual({ phone: "+14155550100" });
    expect(parsePhone("0044 7700 900123")).toEqual({ phone: "+447700900123" });
    expect(normalizePhone("+251.911.123456")).toBe("+251911123456");
  });

  it("rejects what the backend would reject (+ and 6-15 digits)", () => {
    expect(parsePhone("07700900123")).toHaveProperty("error");
    expect(parsePhone("+12345")).toHaveProperty("error");
    expect(parsePhone("+1234567890123456")).toHaveProperty("error");
    expect(parsePhone("+44abc")).toHaveProperty("error");
    expect(isValidE164("+123456")).toBe(true);
    expect(isValidE164("+123456789012345")).toBe(true);
  });
});

describe("address without a postcode", () => {
  it("only needs country, street and city", () => {
    const draft = { ...emptyDraft(), countryId: "ae", line1: "Sheikh Zayed Rd", city: "Dubai" };
    expect(addressDraftToInput(draft)).toEqual({
      countryId: "ae", line1: "Sheikh Zayed Rd", line2: null, city: "Dubai", region: null, postalCode: null,
    });
    expect(addressDraftToInput({ ...draft, postalCode: " 12345 " })?.postalCode).toBe("12345");
    expect(addressDraftToInput({ ...draft, city: "" })).toBeNull();
  });
});

function emptyDraft() {
  return emptyAddressDraft();
}

describe("manual dispatch", () => {
  const items = [{ orderItemId: "i1", quantity: 2 }];

  it("requires a carrier but not a tracking number", () => {
    expect(manualShipmentInput("", "TRK1", items)).toHaveProperty("error");
    expect(manualShipmentInput("  ", "", items)).toHaveProperty("error");
    expect(manualShipmentInput("DHL", "", items)).toEqual({
      input: { mode: "EXTERNAL", items, packages: [], carrierName: "DHL", trackingNumber: null },
    });
    expect(manualShipmentInput(" DHL ", " trk1 ", items)).toMatchObject({
      input: { carrierName: "DHL", trackingNumber: "trk1" },
    });
  });
});

describe("product availability wording", () => {
  it("explains why a product can't be bought", () => {
    expect(unavailableMessage("NOT_AVAILABLE_IN_MARKET")).toBe("This item isn't sold in your country.");
    expect(unavailableMessage("NO_PRICE_FOR_MARKET", "Kenya")).toBe("This item doesn't have a price for Kenya yet.");
    expect(unavailableMessage("CHECKOUT_UNAVAILABLE_IN_MARKET")).toBe("Checkout isn't open in your country yet.");
    expect(unavailableMessage("SOMETHING_ELSE")).toBe("This item can't be bought right now.");
    expect(unavailableMessage(null)).toBe("This item can't be bought right now.");
    expect(unavailableLabel("OUT_OF_STOCK")).toBe("Sold out");
    expect(unavailableLabel("PRODUCT_NOT_PUBLISHED")).toBe("Unavailable");
  });
});
