import { setStock } from "@/app/business/[account]/products/actions";
import { isPlain } from "@/lib/business/labels";
import type { InventoryRow, SellerProduct } from "@/lib/business/types";
import { ActionForm } from "./action-form";
import { Card, INPUT, Notice } from "./ui";

interface StockRow {
  key: string;
  variantId: string;
  locationId: string;
  name: string;
  onHand: number;
  reserved: number;
  /** Null when this option was never stocked at the location. */
  threshold: number | null;
}

/** Stock per option and location. Kept apart from the product form, because orders change it all the time. */
export function StockCard({ shopId, product, inventory, location }: {
  shopId: string;
  product: SellerProduct;
  inventory: InventoryRow[];
  /** Where options without stock get their first. */
  location: { id: string; name: string } | null;
}) {
  const many = new Set([...inventory.map((r) => r.locationId), ...(location ? [location.id] : [])]).size > 1;
  const rows = product.variants.filter((v) => v.status === "ACTIVE").flatMap((v): StockRow[] => {
    const name = (place: string) => [isPlain(v.label) ? null : v.label, many ? place : null].filter(Boolean).join(", ");
    const own = inventory.filter((r) => r.variantId === v.id);
    if (own.length === 0 && location) {
      return [{ key: v.id, variantId: v.id, locationId: location.id, name: name(location.name), onHand: 0, reserved: 0, threshold: null }];
    }
    return own.map((r) => ({
      key: r.inventoryItemId, variantId: v.id, locationId: r.locationId, name: name(r.locationName),
      onHand: r.onHand, reserved: r.reserved, threshold: r.lowStockThreshold,
    }));
  });

  return (
    <Card title="Stock" flush>
      {rows.length === 0 ? (
        <div className="p-5">
          <Notice tone="amber">Your shop has no stock location yet. Save the address you send orders from under Products, Shop settings.</Notice>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.key} className="p-5">
              <p className="mb-3 text-sm text-muted">
                {r.name && <span className="font-semibold text-ink">{r.name}. </span>}
                {r.onHand} in stock{r.reserved > 0 ? `, ${r.reserved} of them set aside for orders` : ""}.
              </p>
              {/* Keyed by the saved numbers, so that the fields start again from what is stored now. */}
              <ActionForm
                key={`${r.onHand}-${r.threshold}`}
                action={setStock.bind(null, shopId, r.variantId, r.locationId, r.onHand)}
                label="Save stock"
                busy="Saving…"
              >
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)]">
                  <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
                    In stock now
                    <input name="count" inputMode="numeric" pattern="[0-9]{1,6}" required defaultValue={r.onHand} autoComplete="off" className={INPUT} />
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
                    Warn me at
                    <input name="low" inputMode="numeric" pattern="[0-9]{1,6}" defaultValue={r.threshold ?? ""} autoComplete="off" className={INPUT} />
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
                    Why it changed, optional
                    <input name="reason" maxLength={500} placeholder="New delivery, damaged…" className={INPUT} />
                  </label>
                </div>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
