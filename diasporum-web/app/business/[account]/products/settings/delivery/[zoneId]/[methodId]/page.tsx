import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { deleteMethod } from "../../../actions";
import { RemoveButton } from "@/components/business/remove-button";
import { SettingPage, ShopAdmin } from "@/components/business/shop-admin";
import { MethodForm } from "@/components/business/shop-settings-forms";
import { signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { draftFromMethod, findMethod } from "@/lib/business/shop-settings";

export const metadata: Metadata = { title: "Delivery" };

export default function MethodPage(props: PageProps<"/business/[account]/products/settings/delivery/[zoneId]/[methodId]">) {
  return (
    <ShopAdmin title="Delivery" page={props}>
      {async ({ account, shop, href }) => {
        const { zoneId, methodId } = await props.params;
        const [{ zones, shippoAvailable }, market] = await signedIn(() => Promise.all([api.shippingConfig(shop.id), api.market(shop.primaryMarketCountryId)]));
        const method = findMethod(zones, zoneId, methodId) ?? notFound();
        return (
          <SettingPage title={method.name} description={`Delivers to ${zones.find((z) => z.id === zoneId)?.name}`} back={href("")}>
            <MethodForm
              target={{ account: account.id, shopId: shop.id }}
              zoneId={zoneId}
              methodId={method.id}
              start={draftFromMethod(method, market.defaultCurrency)}
              currency={method.currencyCode ?? market.defaultCurrency}
              livePrices={shippoAvailable}
              back={href("")}
            />
            <RemoveButton
              label="Delete delivery"
              busyLabel="Deleting…"
              question={`Delete ${method.name}?`}
              detail="Buyers can't choose it any more. Orders already placed stay as they are."
              note="Stop offering this way to deliver."
              action={deleteMethod.bind(null, shop.id, method.id)}
              next={href("")}
            />
          </SettingPage>
        );
      }}
    </ShopAdmin>
  );
}
