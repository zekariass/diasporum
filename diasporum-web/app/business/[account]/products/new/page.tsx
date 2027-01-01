import type { Metadata } from "next";
import { Suspense } from "react";
import { NoShop, NotYourRole } from "@/components/business/no-shop";
import { ProductEditor } from "@/components/business/product-editor";
import { PageBody, PageHeader, PageSkeleton } from "@/components/business/ui";
import { can, pickShop, requireAccount } from "@/lib/business/access";
import { accountPath, param } from "@/lib/business/paths";

export const metadata: Metadata = { title: "Add product" };

type Props = PageProps<"/business/[account]/products/new">;

export default function NewProductPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewProduct {...props} />
    </Suspense>
  );
}

async function NewProduct({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  const shop = pickShop(account, param((await searchParams).shop));
  if (!shop) return <NoShop title="Add product" account={account.name} />;
  if (!can(shop, "CATALOG_EDIT")) return <NotYourRole title="Add product" what="adding products" />;
  const back = accountPath(account.id, "products", { shop: account.shops.length > 1 ? shop.id : null });
  return (
    <>
      <PageHeader title="Add product" description={`In ${shop.name}`} back={{ href: back, label: "All products" }} />
      <PageBody>
        <ProductEditor account={account} shop={shop} stored={null} />
      </PageBody>
    </>
  );
}
