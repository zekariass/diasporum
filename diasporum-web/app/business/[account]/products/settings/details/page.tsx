import type { Metadata } from "next";
import { SettingPage, ShopAdmin } from "@/components/business/shop-admin";
import { ShopDetailsForm } from "@/components/business/shop-settings-forms";
import { signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { draftFromShop } from "@/lib/business/shop-settings";

export const metadata: Metadata = { title: "Your shop" };

export default function ShopDetailsPage(props: PageProps<"/business/[account]/products/settings/details">) {
  return (
    <ShopAdmin title="Your shop" page={props}>
      {async ({ account, shop, href }) => {
        const stored = await signedIn(() => api.shopDetail(shop.id));
        const photos = [...stored.gallery, { mediaId: stored.logoMediaId, url: stored.logoUrl }, { mediaId: stored.coverMediaId, url: stored.coverUrl }];
        return (
          <SettingPage title="Your shop" description="What buyers see when they open your shop" back={href("")}>
            <ShopDetailsForm
              target={{ account: account.id, shopId: shop.id }}
              start={draftFromShop(stored)}
              urls={Object.fromEntries(photos.flatMap((p) => (p.mediaId && p.url ? [[p.mediaId, p.url]] : [])))}
              open={stored.shop.status === "ACTIVE"}
              back={href("")}
            />
          </SettingPage>
        );
      }}
    </ShopAdmin>
  );
}
