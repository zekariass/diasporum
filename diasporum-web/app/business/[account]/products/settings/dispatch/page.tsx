import type { Metadata } from "next";
import { SettingPage, ShopAdmin } from "@/components/business/shop-admin";
import { DispatchForm } from "@/components/business/shop-settings-forms";
import { signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { draftFromDispatch } from "@/lib/business/shop-settings";

export const metadata: Metadata = { title: "Sending orders" };

export default function DispatchPage(props: PageProps<"/business/[account]/products/settings/dispatch">) {
  return (
    <ShopAdmin title="Sending orders" page={props}>
      {async ({ account, shop, href }) => {
        const [{ shop: stored, shippingProfile }, active] = await signedIn(() => Promise.all([api.shopDetail(shop.id), api.countries()]));
        const origin = shippingProfile?.origin;
        // The saved country stays a choice, also when it isn't offered any more.
        const countries = !origin || active.some((c) => c.id === origin.countryId) ? active : [{ id: origin.countryId, name: origin.countryName }, ...active];
        return (
          <SettingPage title="Sending orders" description="Where your parcels leave from, and how soon" back={href("")}>
            <DispatchForm
              target={{ account: account.id, shopId: shop.id }}
              start={draftFromDispatch(shippingProfile, shop.primaryMarketCountryId, stored.showOriginTown)}
              countries={countries}
              back={href("")}
            />
          </SettingPage>
        );
      }}
    </ShopAdmin>
  );
}
