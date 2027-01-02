import { Suspense, type ReactNode } from "react";
import { can, pickShop, requireAccount, type Account } from "@/lib/business/access";
import { accountPath, param } from "@/lib/business/paths";
import type { SellerShop } from "@/lib/business/types";
import { NoShop, NotYourRole } from "./no-shop";
import { PageBody, PageHeader, PageSkeleton } from "./ui";

interface Props {
  title: string;
  page: { params: Promise<{ account: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
  /** The page itself. `href` is the address of a settings page ("" for the first one). */
  children: (at: { account: Account; shop: SellerShop; href: (page: string) => string }) => Promise<ReactNode>;
}

/** A page of the shop settings, which only owners and administrators of the shop open. */
export function ShopAdmin(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Checked {...props} />
    </Suspense>
  );
}

async function Checked({ title, page, children }: Props) {
  const account = await requireAccount((await page.params).account);
  const shop = pickShop(account, param((await page.searchParams).shop));
  if (!shop) return <NoShop title={title} account={account.name} />;
  if (!can(shop, "SHOP_ADMIN")) return <NotYourRole title={title} what="shop settings" />;
  const href = (to: string) => accountPath(account.id, `products/settings${to && `/${to}`}`, { shop: account.shops.length > 1 ? shop.id : null });
  return children({ account, shop, href });
}

/** Header and body of a page that changes one setting. */
export function SettingPage({ title, description, back, children }: { title: string; description?: string; back: string; children: ReactNode }) {
  return (
    <>
      <PageHeader title={title} description={description} back={{ href: back, label: "Shop settings" }} />
      <PageBody>{children}</PageBody>
    </>
  );
}
