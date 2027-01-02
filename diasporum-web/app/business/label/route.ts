import type { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { attempt, getWorkspace } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { BUSINESS_PREFIX, accountPath } from "@/lib/business/paths";

/** Opens a parcel's label. Its address at the delivery service works only for a while, so it is asked for each time. */
export async function GET(request: NextRequest) {
  const [shopId, orderId, parcelId] = ["shop", "order", "parcel"].map((key) => request.nextUrl.searchParams.get(key) ?? "");
  const { accounts } = await getWorkspace();
  const account = accounts.find((a) => a.shops.some((s) => s.id === shopId));
  if (!account) redirect(BUSINESS_PREFIX);
  const file = await attempt(() => api.labelFile(shopId, orderId, parcelId));
  if (file.ok && /^https:\/\//.test(file.data.url)) redirect(file.data.url);
  redirect(accountPath(account.id, "orders", { shop: account.shops.length > 1 ? shopId : null, order: orderId, print: "failed" }));
}
