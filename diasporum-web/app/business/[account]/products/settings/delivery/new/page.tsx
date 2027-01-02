import type { Metadata } from "next";
import { SettingPage, ShopAdmin } from "@/components/business/shop-admin";
import { AreaForm } from "@/components/business/shop-settings-forms";
import { signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";

export const metadata: Metadata = { title: "New delivery area" };

export default function NewAreaPage(props: PageProps<"/business/[account]/products/settings/delivery/new">) {
  return (
    <ShopAdmin title="New delivery area" page={props}>
      {async ({ account, shop, href }) => {
        const [countries, { zones }] = await signedIn(() => Promise.all([api.countries(), api.shippingConfig(shop.id)]));
        // Most shops start with their own country.
        const home = zones.length === 0 ? countries.filter((c) => c.id === shop.primaryMarketCountryId) : [];
        return (
          <SettingPage title="New delivery area" description="Countries you send to for the same price" back={href("")}>
            <AreaForm
              target={{ account: account.id, shopId: shop.id }}
              zoneId={null}
              start={{ name: home[0]?.name ?? "", countryIds: home.map((c) => c.id) }}
              countries={countries}
              back={href("")}
            />
          </SettingPage>
        );
      }}
    </ShopAdmin>
  );
}
