import type { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { getWorkspace, refreshDashboard } from "@/lib/business/access";
import { BUSINESS_PREFIX, accountPath } from "@/lib/business/paths";

/**
 * Where the payment company's set-up page sends a seller back to (DIASPORUM_SHOP_CONNECT_WEB_URL in
 * the backend). The address proves nothing: the page it opens asks the payment company how things stand.
 */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const shopId = query.get("shop");
  const { accounts } = await getWorkspace();
  const account = accounts.find((a) => a.shops.some((s) => s.id === shopId));
  if (!account) redirect(BUSINESS_PREFIX);
  refreshDashboard();
  redirect(accountPath(account.id, "money/accounts", { shop: account.shops.length > 1 ? shopId : null, setup: query.get("again") === "1" ? "again" : "back" }));
}
