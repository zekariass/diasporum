import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { pauseProduct, publishProduct } from "../actions";
import { ActionForm } from "@/components/business/action-form";
import { NoShop } from "@/components/business/no-shop";
import { ProductEditor } from "@/components/business/product-editor";
import { StockCard } from "@/components/business/stock-card";
import { Card, Notice, PageBody, PageHeader, PageSkeleton, Status } from "@/components/business/ui";
import { can, orNotFound, pickShop, requireAccount, signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { productStatus, publishIssue } from "@/lib/business/labels";
import { accountPath, isUuid, param } from "@/lib/business/paths";
import type { SellerProduct } from "@/lib/business/types";

export const metadata: Metadata = { title: "Edit product" };

type Props = PageProps<"/business/[account]/products/[productId]">;

export default function ProductPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Product {...props} />
    </Suspense>
  );
}

async function Product({ params, searchParams }: Props) {
  const { account: accountId, productId } = await params;
  const account = await requireAccount(accountId);
  if (!isUuid(productId)) notFound();
  const query = await searchParams;
  const shop = pickShop(account, param(query.shop));
  if (!shop) return <NoShop title="Edit product" account={account.name} />;

  const product = await orNotFound(() => api.getProduct(shop.id, productId));
  const mayStock = can(shop, "INVENTORY");
  const [definitions, inventory, locations] = await signedIn(() => Promise.all([
    api.categoryAttributes(product.categoryId),
    mayStock ? api.inventory(shop.id, product.name) : [],
    mayStock ? api.stockLocations(shop.id) : [],
  ]));
  const names = Object.fromEntries(definitions.map((d) => [d.attributeKey, d.displayName]));
  const mayPublish = can(shop, "LISTING_LIFECYCLE");
  const live = ["PUBLISHED", "OUT_OF_STOCK"].includes(product.status);
  const back = accountPath(account.id, "products", { shop: account.shops.length > 1 ? shop.id : null });

  return (
    <>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2.5">{product.name} <Status look={productStatus(product.status)} /></span>}
        back={{ href: back, label: "All products" }}
      >
        {mayPublish && live && <ActionForm action={pauseProduct.bind(null, shop.id, product.id)} label="Pause" busy="Pausing…" />}
        {mayPublish && product.status === "PAUSED" && product.publishIssues.length === 0 && (
          <ActionForm action={publishProduct.bind(null, shop.id, product.id)} label="Put on sale" busy="Saving…" primary />
        )}
      </PageHeader>
      <PageBody>
        <Saved saved={param(query.saved)} product={product} />
        {!live && product.publishIssues.length > 0 && (
          <Notice tone="amber">
            <p className="font-semibold">Before this can go on sale:</p>
            <ul className="mt-1 list-disc pl-5">
              {product.publishIssues.map((code) => (
                <li key={code}>{publishIssue(code, names)}</li>
              ))}
            </ul>
          </Notice>
        )}
        {mayStock && (
          <StockCard
            shopId={shop.id}
            product={product}
            inventory={inventory.filter((r) => r.productId === product.id)}
            location={locations.find((l) => l.status === "ACTIVE") ?? null}
          />
        )}
        {can(shop, "CATALOG_EDIT") ? (
          <ProductEditor account={account} shop={shop} stored={product} />
        ) : (
          <Card title="Details">
            <p className="text-sm text-muted">Your role doesn&apos;t include changing products. Ask an owner or administrator of this business if you need it.</p>
          </Card>
        )}
      </PageBody>
    </>
  );
}

/** What the last save did, from the address it opened (see saveProduct). */
function Saved({ saved, product }: { saved: string; product: SellerProduct }) {
  if (saved === "incomplete" && ["DRAFT", "REJECTED", "PAUSED"].includes(product.status)) {
    return <Notice tone="amber" role="status">Saved, but it isn&apos;t on sale yet.</Notice>;
  }
  if (saved !== "yes" && saved !== "published") return null;
  const then = product.status === "PENDING_REVIEW"
    ? " It goes on sale once Diasporum has checked it."
    : saved === "published" && product.status === "PUBLISHED"
      ? " It is on sale now."
      : saved === "published" && product.status === "OUT_OF_STOCK"
        ? " Add stock and it goes on sale."
        : "";
  return <Notice tone="green" role="status">Saved.{then}</Notice>;
}
