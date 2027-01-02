import { plural } from "./format.ts";
import { linesToSend } from "./orders.ts";
import { problemText } from "./messages.ts";
import { shown, sizeOf, texts } from "./shop-settings.ts";
import type { LabelRate, SellerOrderDetail, Shipment, ShippingProfile } from "./types.ts";

/** Describing a parcel and buying its label. The backend only sells prices that it offered itself. */

const SIZES = ["weight", "length", "width", "height"] as const;

/** Kilograms and centimetres, as typed. */
export type ParcelDraft = Record<(typeof SIZES)[number], string> & {
  /** How many of each order item go in, by its id. */
  items: Record<string, number>;
};

/** An item that can go into the parcel, and how many of it. */
export interface PackLine {
  id: string;
  name: string;
  quantity: number;
}

/** What can go into a parcel. `changing`: one that is described again, so what is in it counts too. */
export function packLines(order: Pick<SellerOrderDetail, "items" | "shipments">, changing: string | null, name: (item: SellerOrderDetail["items"][number]) => string): PackLine[] {
  const left = linesToSend({ items: order.items, shipments: order.shipments.filter((s) => s.id !== changing) });
  return left.flatMap((l) => {
    const item = order.items.find((i) => i.id === l.orderItemId);
    return item ? [{ id: item.id, name: name(item), quantity: l.quantity }] : [];
  });
}

/** Starts with everything in, and the sizes of the parcel that is changed or else the shop's usual one. */
export function newParcel(lines: readonly PackLine[], changing: Shipment | null, usual: ShippingProfile | null): ParcelDraft {
  const p = changing?.packages[0];
  return {
    weight: shown(p?.weightGrams ?? usual?.defaultWeightGrams ?? null, 3),
    length: shown(p?.lengthMm ?? usual?.defaultLengthMm ?? null, 1),
    width: shown(p?.widthMm ?? usual?.defaultWidthMm ?? null, 1),
    height: shown(p?.heightMm ?? usual?.defaultHeightMm ?? null, 1),
    items: Object.fromEntries(lines.map((l) => [l.id, changing ? Math.min(l.quantity, changing.items.find((i) => i.orderItemId === l.id)?.quantity ?? 0) : l.quantity])),
  };
}

type Built = { ok: true; input: { items: { orderItemId: string; quantity: number }[]; packages: Record<string, number>[] } } | { ok: false; error: string };

/** `form` comes from the browser, `lines` from the order as it is now. */
export function parcelInput(form: unknown, lines: readonly PackLine[]): Built {
  const d = texts(form, SIZES);
  const chosen = (form as { items?: unknown } | null)?.items;
  if (!d || typeof chosen !== "object" || chosen === null) return { ok: false, error: "Something is off with this page. Reload it and try again." };
  const items: { orderItemId: string; quantity: number }[] = [];
  for (const [id, quantity] of Object.entries(chosen)) {
    if (quantity === 0) continue;
    const line = lines.find((l) => l.id === id);
    if (!line || !Number.isInteger(quantity) || quantity < 0 || quantity > line.quantity) return { ok: false, error: "This order has changed. Reload the page and try again." };
    items.push({ orderItemId: id, quantity });
  }
  if (items.length === 0) return { ok: false, error: "Choose what goes into the parcel." };
  const weight = sizeOf(d.weight, 3);
  if (!weight) return { ok: false, error: "Write the weight in kilograms, such as 0.5." };
  const [length, width, height] = [d.length, d.width, d.height].map((side) => sizeOf(side, 1));
  if (!length || !width || !height) return { ok: false, error: "Write the three sizes in centimetres, such as 30." };
  return { ok: true, input: { items, packages: [{ weightGrams: weight, lengthMm: length, widthMm: width, heightMm: height }] } };
}

/** "0.5 kg, 30 × 20 × 10 cm" */
export function parcelSize({ packages }: Pick<Shipment, "packages">): string {
  return packages.map((p) => `${p.weightGrams / 1000} kg, ${[p.lengthMm, p.widthMm, p.heightMm].map((mm) => mm / 10).join(" × ")} cm`).join("; ");
}

/** The same service at another moment gets another `rateId`, so this tells prices apart. */
export const rateKey = (r: LabelRate) => `${r.carrierName} ${r.serviceName}`;

/** What can be bought for the order, cheapest first: labels are paid from the shop's earnings in its currency. */
export function offeredRates(rates: readonly LabelRate[], currencyCode: string): LabelRate[] {
  const seen = new Set<string>();
  return rates
    .filter((r) => r.amount.currencyCode === currencyCode)
    .sort((a, b) => a.amount.amountMinor - b.amount.amountMinor)
    .filter((r) => !seen.has(rateKey(r)) && seen.add(rateKey(r)));
}

export const arrival = ({ estimatedDays: days }: LabelRate): string => (days === null ? "No delivery time given" : days === 0 ? "Arrives the same day" : `Takes about ${plural(days, "day")}`);

/** What went wrong with a label. */
export function labelProblem(code: string): string {
  if (code === "SHIPPING_PROVIDER_UNAVAILABLE") return "Labels can't be bought right now. Send the parcel yourself, or try again later.";
  const refused = "LABEL_PURCHASE_FAILED:";
  if (!code.startsWith(refused)) return problemText({ code });
  // In the delivery company's own words, which say what to put right.
  const why = code.slice(refused.length).trim();
  return `The label couldn't be bought, and you paid nothing.${why && why !== "PROVIDER" && !why.startsWith("Shippo answered") ? ` The delivery company says: ${why.slice(0, 300)}` : " Try another one."}`;
}
