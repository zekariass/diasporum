import type { Metadata } from "next";
import { Suspense } from "react";
import { CodeForm } from "@/components/business/code-form";
import { NoShop, NotYourRole } from "@/components/business/no-shop";
import { PageBody, PageHeader, PageSkeleton } from "@/components/business/ui";
import { can, pickShop, requireAccount, signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { newCode } from "@/lib/business/codes";
import { accountPath, param } from "@/lib/business/paths";

export const metadata: Metadata = { title: "New code" };

type Props = PageProps<"/business/[account]/products/codes/new">;

export default function NewDiscountCodePage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewDiscountCode {...props} />
    </Suspense>
  );
}

async function NewDiscountCode({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  const shop = pickShop(account, param((await searchParams).shop));
  if (!shop) return <NoShop title="New code" account={account.name} />;
  if (!can(shop, "SHOP_ADMIN")) return <NotYourRole title="New code" what="making discount codes" />;
  const market = await signedIn(() => api.market(shop.primaryMarketCountryId));
  const back = accountPath(account.id, "products/codes", { shop: account.shops.length > 1 ? shop.id : null });
  return (
    <>
      <PageHeader title="New code" description={`For products in ${shop.name}`} back={{ href: back, label: "Discount codes" }} />
      <PageBody>
        <CodeForm
          target={{ kind: "shop", account: account.id, shopId: shop.id }}
          start={newCode([], await viewerTimezone(), new Date())}
          currency={market.defaultCurrency}
          back={back}
        />
      </PageBody>
    </>
  );
}
