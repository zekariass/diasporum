import { buildReturnRequest, initialReturnDrafts } from "@/features/shop/utils/returns";
import type { OrderItemView } from "@/features/shop/types/shop-types";

const money = { amountMinor: 1000, currencyCode: "GBP", exponent: 2 };
function item(id: string, quantity: number, returnableQuantity: number): OrderItemView {
  return {
    id, sellerOrderId: "so", productId: `p-${id}`, variantId: `v-${id}`, productName: `Item ${id}`,
    variantLabel: "Default", condition: "NEW", quantity, unitPrice: money, discount: money, tax: money,
    lineTotal: money, imageMediaId: null, imageUrl: null, reviewed: false, returnableQuantity,
    shippedQuantity: quantity,
  };
}

describe("buildReturnRequest", () => {
  const items = [item("a", 3, 3), item("b", 2, 2), item("c", 1, 0)];

  it("starts with every returnable item unselected", () => {
    const drafts = initialReturnDrafts(items);
    expect(Object.keys(drafts)).toEqual(["a", "b"]);
    expect(drafts.a).toEqual({ selected: false, quantity: 3, resolution: "REFUND" });
  });

  it("sends only the selected items with their quantity and resolution", () => {
    const drafts = initialReturnDrafts(items);
    drafts.b = { selected: true, quantity: 1, resolution: "EXCHANGE" };
    const body = buildReturnRequest(items, drafts, "WRONG_ITEM", "  wrong size ", ["m1"]);
    expect(body).toEqual({
      reasonCode: "WRONG_ITEM",
      description: "wrong size",
      items: [{ orderItemId: "b", quantity: 1, resolution: "EXCHANGE" }],
      mediaIds: ["m1"],
    });
  });

  it("clamps quantities to what is returnable and drops zero quantities", () => {
    const drafts = initialReturnDrafts(items);
    drafts.a = { selected: true, quantity: 9, resolution: "REFUND" };
    drafts.b = { selected: true, quantity: 0, resolution: "REFUND" };
    const body = buildReturnRequest(items, drafts, "DAMAGED", "", []);
    expect(body?.items).toEqual([{ orderItemId: "a", quantity: 3, resolution: "REFUND" }]);
    expect(body).not.toHaveProperty("description");
    expect(body).not.toHaveProperty("mediaIds");
  });

  it("returns null without a reason or a selected item", () => {
    const drafts = initialReturnDrafts(items);
    expect(buildReturnRequest(items, drafts, "DAMAGED", "", [])).toBeNull();
    drafts.a = { ...drafts.a, selected: true };
    expect(buildReturnRequest(items, drafts, null, "", [])).toBeNull();
  });

  it("caps photos at five", () => {
    const drafts = initialReturnDrafts(items);
    drafts.a = { ...drafts.a, selected: true };
    const body = buildReturnRequest(items, drafts, "OTHER", "", ["1", "2", "3", "4", "5", "6"]);
    expect(body?.mediaIds).toHaveLength(5);
  });
});
