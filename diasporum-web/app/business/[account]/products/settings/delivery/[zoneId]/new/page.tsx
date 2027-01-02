import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SettingPage, ShopAdmin } from "@/components/business/shop-admin";
import { MethodForm } from "@/components/business/shop-settings-forms";
import { signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { draftFromMethod } from "@/lib/business/shop-settings";

export const metadata: Metadata = { title: "Add delivery" };

export default function NewMethodPage(props: PageProps<"/business/[account]/products/settings/delivery/[zoneId]/new">) {
  return (
    <ShopAdmin title="Add delivery" page={props}>
      {async ({ account, shop, href }) => {
        const { zoneId } = await props.params;
        const [{ zones, shippoAvailable }, market] = await signedIn(() => Promise.all([api.shippingConfig(shop.id), api.market(shop.primaryMarketCountryId)]));
        const zone = zones.find((z) => z.id === zoneId) ?? notFound();
        return (
          <SettingPage title="Add delivery" description={`A way to deliver to ${zone.name}`} back={href("")}>
            <MethodForm
              target={{ account: account.id, shopId: shop.id }}
              zoneId={zone.id}
              methodId={null}
              start={draftFromMethod(null, market.defaultCurrency)}
              currency={market.defaultCurrency}
              livePrices={shippoAvailable}
              back={href("")}
            />
          </SettingPage>
        );
      }}
    </ShopAdmin>
  );
}
